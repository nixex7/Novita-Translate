const RESEND_URL = "https://api.resend.com/emails";
const APIMAILER_URL = "https://apimailer.cc/v1/send";

export async function sendVerificationEmail(env, email, code, fetchImpl = fetch) {
  const subject = "Your Novita Translate sign-in code";
  const text = "Your verification code is " + code + ". It expires in 10 minutes. If you did not request it, ignore this email.";
  const provider = String(env.EMAIL_PROVIDER || "resend").trim().toLowerCase();

  if (provider === "console") {
    if (env.APP_ENV !== "development" || env.ENABLE_DEV_EMAIL_CODES !== "true") {
      throw new Error("Console email delivery is available only in explicitly enabled development mode.");
    }
    console.log("[Novita Translate DEV verification]", { to: email, code, expiresInMinutes: 10 });
    return;
  }

  if (provider === "apimailer") {
    if (!env.APIMAILER_API_TOKEN) throw new Error("APIMailer is selected but APIMAILER_API_TOKEN is not configured.");
    const response = await fetchImpl(APIMAILER_URL, {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.APIMAILER_API_TOKEN,
        "content-type": "application/json"
      },
      body: JSON.stringify({ to: email, subject, body: text })
    });
    if (!response.ok) throw new Error("APIMailer returned HTTP " + response.status);
    return;
  }

  if (provider !== "resend") throw new Error("Unsupported email provider.");
  if (!env.RESEND_API_KEY || !env.FROM_EMAIL) throw new Error("Resend email delivery is not configured.");
  const response = await fetchImpl(RESEND_URL, {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.RESEND_API_KEY,
      "content-type": "application/json"
    },
    body: JSON.stringify({ from: env.FROM_EMAIL, to: [email], subject, text })
  });
  if (!response.ok) throw new Error("Resend returned HTTP " + response.status);
}
