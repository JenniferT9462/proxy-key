// proxy-key: a tiny server that keeps your AI key secret.
//
//   Your page  --POST /chat {message}-->  proxy-key  --key + message-->  Gemini
//   Your page  <------- {reply} --------  proxy-key  <---- answer -----  Gemini
//
// The key lives ONLY here, in a Render environment variable (GEMINI_API_KEY).
// It is never sent to the browser, so nobody can find it in DevTools.
//
// You don't need to change this file. Settings go in Render → Environment:
//   GEMINI_API_KEY   your free key from Google AI Studio            (required)
//   ALLOWED_ORIGIN   your GitHub Pages address, like https://username.github.io
//                    (no slash at the end; several? separate them with commas)
//   GEMINI_MODEL     optional, defaults to the model below

import { createServer } from "http";

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";

// Live Server (your own computer) is always allowed, so you can test before pushing.
const allowedOrigins = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
].concat(
  (process.env.ALLOWED_ORIGIN || "")
    .split(",")
    .map(function (origin) {
      // Browsers send the address in lowercase, so JenniferT9462 works too.
      return origin.trim().replace(/\/$/, "").toLowerCase();
    })
    .filter(function (origin) {
      return origin !== "";
    }),
);

const MAX_MESSAGE = 1000; // characters the user can send
const MAX_SYSTEM = 4000; // characters for the system prompt (capstone)
const MAX_BODY = 20000; // bytes for the whole request

function sendJson(res, status, data, origin) {
  const headers = { "Content-Type": "application/json" };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

async function askGemini(message, system) {
  const body = { contents: [{ parts: [{ text: message }] }] };
  if (system) {
    body.system_instruction = { parts: [{ text: system }] };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  // Gemini sometimes says 503 "busy". Wait a moment and ask again (3 tries).
  let response;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": API_KEY,
      },
      body: JSON.stringify(body),
    });
    if (response.status !== 503 || attempt === 3) break;
    console.log(`Gemini is busy (503). Trying again (${attempt + 1} of 3)...`);
    await new Promise(function (resolve) {
      setTimeout(resolve, attempt * 1500);
    });
  }

  if (!response.ok) {
    console.log("Gemini said no:", response.status, await response.text());
    if (response.status === 503) {
      return {
        error: "The AI is busy right now (status 503). Try again in a minute.",
        status: 503,
      };
    }
    return {
      error: `The AI said no (status ${response.status}).`,
      status: response.status,
    };
  }

  const data = await response.json();
  const parts =
    data.candidates && data.candidates[0] && data.candidates[0].content
      ? data.candidates[0].content.parts
      : null;
  if (!parts) {
    return {
      error: "The AI sent back no text. Try asking another way.",
      status: 502,
    };
  }
  return {
    reply: parts
      .map(function (part) {
        return part.text || "";
      })
      .join(""),
  };
}

const server = createServer(function (req, res) {
  const origin = req.headers.origin;
  const originAllowed = !origin || allowedOrigins.includes(origin);
  const corsOrigin = origin && originAllowed ? origin : null;

  // The browser asks "may I?" before a JSON POST. This is the answer.
  if (req.method === "OPTIONS") {
    if (!originAllowed) {
      res.writeHead(403);
      return res.end();
    }
    res.writeHead(204, {
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    });
    return res.end();
  }

  // Visit the Render address in a browser to check it's awake.
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end(
      "proxy-key is running.\n" +
        `Key set: ${API_KEY ? "yes" : "NO - add GEMINI_API_KEY in Render → Environment"}\n` +
        `Allowed pages: ${allowedOrigins.join(", ")}\n` +
        'Send a POST to /chat with {"message": "..."}.',
    );
  }

  if (req.method !== "POST" || req.url !== "/chat") {
    return sendJson(
      res,
      404,
      { error: "Not found. Use POST /chat." },
      corsOrigin,
    );
  }

  if (!originAllowed) {
    console.log("Blocked a request from", origin);
    return sendJson(
      res,
      403,
      {
        error: `This page isn't allowed. Add ${origin} to ALLOWED_ORIGIN in Render.`,
      },
      null,
    );
  }

  if (!API_KEY) {
    return sendJson(
      res,
      500,
      {
        error:
          "No key on the server. Add GEMINI_API_KEY in Render → Environment.",
      },
      corsOrigin,
    );
  }

  let raw = "";
  let tooBig = false;
  req.on("data", function (chunk) {
    raw += chunk;
    if (raw.length > MAX_BODY) {
      tooBig = true;
      req.destroy();
    }
  });

  req.on("end", async function () {
    if (tooBig) return;

    let input;
    try {
      input = JSON.parse(raw);
    } catch (error) {
      return sendJson(
        res,
        400,
        { error: 'Send JSON, like {"message": "Hi"}.' },
        corsOrigin,
      );
    }

    const message =
      typeof input.message === "string" ? input.message.trim() : "";
    const system = typeof input.system === "string" ? input.system.trim() : "";

    if (message === "") {
      return sendJson(res, 400, { error: "The message is empty." }, corsOrigin);
    }
    if (message.length > MAX_MESSAGE) {
      return sendJson(
        res,
        400,
        { error: `The message is too long (max ${MAX_MESSAGE} characters).` },
        corsOrigin,
      );
    }
    if (system.length > MAX_SYSTEM) {
      return sendJson(
        res,
        400,
        {
          error: `The system prompt is too long (max ${MAX_SYSTEM} characters).`,
        },
        corsOrigin,
      );
    }

    try {
      const result = await askGemini(message, system);
      if (result.error) {
        return sendJson(
          res,
          result.status === 429 || result.status === 503
            ? result.status
            : 502,
          { error: result.error },
          corsOrigin,
        );
      }
      return sendJson(res, 200, { reply: result.reply }, corsOrigin);
    } catch (error) {
      console.log("Couldn't reach Gemini:", error.message);
      return sendJson(
        res,
        502,
        { error: "The server couldn't reach the AI. Try again." },
        corsOrigin,
      );
    }
  });
});

server.listen(PORT, function () {
  console.log(`proxy-key listening on port ${PORT}`);
  console.log("Key set:", API_KEY ? "yes" : "NO");
  console.log("Allowed pages:", allowedOrigins.join(", "));
});
