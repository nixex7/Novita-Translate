FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY main.go ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/waxtap-api .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates ffmpeg
WORKDIR /app
COPY --from=build /out/waxtap-api /usr/local/bin/waxtap-api
ENV PORT=8080
EXPOSE 8080
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/waxtap-api"]
