package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"regexp"
	"strings"
	"time"

	"github.com/colespringer/waxtap/v3"
)

type audioRequest struct {
	URL    string `json:"url"`
	Format string `json:"format"`
}

var videoIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)

func validYouTubeURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	switch host {
	case "youtube.com", "www.youtube.com", "m.youtube.com":
		return u.Path == "/watch" && videoIDPattern.MatchString(u.Query().Get("v"))
	case "youtu.be", "www.youtu.be":
		return videoIDPattern.MatchString(strings.Trim(u.Path, "/"))
	default:
		return false
	}
}

func main() {
	apiKey := os.Getenv("WAXTAP_API_KEY")
	if apiKey == "" {
		log.Fatal("WAXTAP_API_KEY must be set; refusing to start an unauthenticated public API")
	}

	client, err := waxtap.New(waxtap.Options{})
	if err != nil {
		log.Fatalf("initialize WaxTap: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("POST /v1/audio", func(w http.ResponseWriter, r *http.Request) {
		provided := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		if provided == "" || subtle.ConstantTimeCompare([]byte(provided), []byte(apiKey)) != 1 {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 8192)
		defer r.Body.Close()
		var input audioRequest
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			http.Error(w, "Invalid JSON request", http.StatusBadRequest)
			return
		}
		if !validYouTubeURL(input.URL) {
			http.Error(w, "A valid public YouTube video URL is required", http.StatusBadRequest)
			return
		}
		if input.Format != "" && input.Format != "mp3" {
			http.Error(w, "Only mp3 output is supported", http.StatusBadRequest)
			return
		}

		workDir, err := os.MkdirTemp("", "novita-waxtap-")
		if err != nil {
			http.Error(w, "Could not create temporary workspace", http.StatusInternalServerError)
			return
		}
		defer os.RemoveAll(workDir)
		outputPath := filepath.Join(workDir, "audio.mp3")

		ctx, cancel := context.WithTimeout(r.Context(), 7*time.Minute)
		defer cancel()
		_, err = client.Download(ctx, waxtap.Request{
			URL: input.URL,
			ProcessSpec: waxtap.ProcessSpec{
				Transcode: &waxtap.TranscodeSpec{Format: waxtap.FormatMP3},
				Output:    waxtap.ToFile(outputPath),
			},
		})
		if err != nil {
			log.Printf("WaxTap extraction failed: %v", err)
			http.Error(w, "WaxTap could not extract this video", http.StatusBadGateway)
			return
		}

		info, err := os.Stat(outputPath)
		if err != nil || info.Size() == 0 {
			if err == nil {
				err = errors.New("empty output")
			}
			log.Printf("WaxTap produced no usable audio: %v", err)
			http.Error(w, "WaxTap produced no usable audio", http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "audio/mpeg")
		w.Header().Set("Content-Length", stringInt64(info.Size()))
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		http.ServeFile(w, r, outputPath)
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{
		Addr:              ":" + port,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Printf("Novita WaxTap adapter listening on :%s", port)
	log.Fatal(server.ListenAndServe())
}

func stringInt64(value int64) string {
	return strconv.FormatInt(value, 10)
}
