# proxy-key

A tiny server that keeps your AI key **secret**, so your GitHub Pages site can use AI
without the key ever reaching the browser.

```
Your page  --POST /chat {"message": "..."}-->  proxy-key  --key + message-->  Gemini
Your page  <---------- {"reply": "..."} -----  proxy-key  <---- answer -----  Gemini
```

The key lives only in Render's **Environment** settings. It's not in this repo,
not in your page, and not in DevTools → Network.

> **Learning only.** Use a free Google AI Studio key. Never a paid or long-term key.

## Deploy it (once)

1. **Fork** this repo (top right → **Create fork**).
2. Go to [render.com](https://render.com) → sign up **with GitHub**.
3. **New** → **Web Service** → pick your `proxy-key` fork.
4. Fill in:
   | Setting | Value |
   | --- | --- |
   | Language | Node |
   | Build Command | `npm install` |
   | Start Command | `npm start` |
   | Instance Type | **Free** |
5. Under **Environment Variables**, add:
   | Key | Value |
   | --- | --- |
   | `GEMINI_API_KEY` | your key from [AI Studio](https://aistudio.google.com/) |
   | `ALLOWED_ORIGIN` | `https://username.github.io` (your Pages address, **no** slash or repo name at the end) |
6. **Deploy Web Service**. Wait for **Live** (a few minutes).
7. Open your address, like `https://proxy-key-abcd.onrender.com`.
   **Check:** it says `proxy-key is running` and `Key set: yes`.

## Use it from your page

```js
const proxyUrl = "https://proxy-key-abcd.onrender.com/chat"; // yours

const response = await fetch(proxyUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "Suggest a taco truck name." })
});
const data = await response.json();
console.log(data.reply);
```

Optional: send a `system` prompt too (the capstone uses this):

```js
body: JSON.stringify({ system: "You are the chef of Taco Rocket...", message: question })
```

The proxy URL is **not** a secret. It's fine in your code. The key is the secret.

## What it answers

| You see | It means |
| --- | --- |
| `{"reply": "..."}` | It worked. |
| `This page isn't allowed` (403) | Add that address to `ALLOWED_ORIGIN` in Render, then wait for it to redeploy. |
| `No key on the server` (500) | Add `GEMINI_API_KEY` in Render → Environment. |
| `The AI said no (status 400/403)` (502) | The key is wrong. Copy it again from AI Studio. |
| `The AI said no (status 429)` | Too many requests on the free plan. Wait a minute. |
| `The message is empty` / `too long` (400) | Send 1–1000 characters. |

## Good to know

- **The free plan sleeps** after 15 minutes. The first request after that can take
  **about a minute**. Open your Render address first to wake it up.
- Live Server (`http://127.0.0.1:5500`) is always allowed, so you can test before pushing.
- Render → your service → **Logs** shows every blocked page and every AI error.
- Postman or Bruno works too: POST to `/chat`, Body → raw → JSON.
- It only does **one thing**: send a message to Gemini and return the text. It never
  sends the key back, and it can't be used to call any other site.
