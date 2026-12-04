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

// Node's built-in tool for making a web server. No packages to install.
import { createServer } from "http";

// process.env holds the settings you typed in Render → Environment.
// The port Render tells us to use (3000 when you run it on your own computer).
const PORT = process.env.PORT || 3000;
// Your secret key. It's read from Render's settings, never written in this file.
const API_KEY = process.env.GEMINI_API_KEY;
// Which Gemini model to ask. Change it in Render with a GEMINI_MODEL setting.
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";

// The list of websites allowed to use this proxy.
// Live Server (your own computer) is always allowed, so you can test before pushing.
const allowedOrigins = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
].concat(
  // Add the address(es) from your ALLOWED_ORIGIN setting, cleaned up.
  (process.env.ALLOWED_ORIGIN || "")
    .split(",")
    .map(function (origin) {
      // Remove spaces and a slash at the end.
      // Browsers send the address in lowercase, so JenniferT9462 works too.
      return origin.trim().replace(/\/$/, "").toLowerCase();
    })
    .filter(function (origin) {
      // Skip empty ones.
      return origin !== "";
    }),
);

// Size limits, so nobody can send a giant request and use up your free key.
const MAX_MESSAGE = 1000; // characters the user can send
const MAX_SYSTEM = 4000; // characters for the system prompt (capstone)
const MAX_BODY = 20000; // bytes for the whole request

// Sends an answer back to the page as JSON, with a status code like 200 or 400.
function sendJson(res, status, data, origin) {
  const headers = { "Content-Type": "application/json" };
  // Tells the browser "this website may read my answer" (CORS).
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

// Asks Gemini the question, WITH the key, and returns only the answer text.
async function askGemini(message, system) {
  // The same body shape as your Week 5 "Ask Gemini" request.
  const body = { contents: [{ parts: [{ text: message }] }] };
  // A system prompt = rules the AI reads before the question (used in the capstone).
  if (system) {
    body.system_instruction = { parts: [{ text: system }] };
  }

  // The same Gemini address as Week 5, with the model name filled in.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  // Gemini sometimes says 503 "busy". Wait a moment and ask again (3 tries).
  let response;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // The key is added HERE, on the server. Your page never sees it.
        "x-goog-api-key": API_KEY,
      },
      body: JSON.stringify(body),
    });
    // Not busy, or out of tries? Stop the loop.
    if (response.status !== 503 || attempt === 3) break;
    console.log(`Gemini is busy (503). Trying again (${attempt + 1} of 3)...`);
    // Wait 1.5 seconds, then 3 seconds, before trying again.
    await new Promise(function (resolve) {
      setTimeout(resolve, attempt * 1500);
    });
  }

  // Gemini sent an error. Write it in Render's Logs, and send a short message back.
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

  // Dig the answer out of Gemini's big JSON (the candidates[0] path from Week 5).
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
  // Join the answer's pieces into one string. This is the "reply" your page gets.
  return {
    reply: parts
      .map(function (part) {
        return part.text || "";
      })
      .join(""),
  };
}

// The server. This function runs every time a request arrives.
// req = the request that came in. res = the answer we send back.
const server = createServer(function (req, res) {
  // Which website sent this? (Postman and Bruno send none, so they're allowed.)
  const origin = req.headers.origin;
  // Is that website on the allowed list?
  const originAllowed = !origin || allowedOrigins.includes(origin);
  // The website we'll let read the answer, or null for none.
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

  // Anything that isn't POST /chat gets a 404.
  if (req.method !== "POST" || req.url !== "/chat") {
    return sendJson(
      res,
      404,
      { error: "Not found. Use POST /chat." },
      corsOrigin,
    );
  }

  // A website that isn't on the list: say no, and write it in Render's Logs.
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

  // No key in Render's settings? Say so.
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

  // The body arrives in small pieces (chunks). Collect them into one string.
  let raw = "";
  let tooBig = false;
  req.on("data", function (chunk) {
    raw += chunk;
    if (raw.length > MAX_BODY) {
      tooBig = true;
      req.destroy();
    }
  });

  // The whole body is here. Now check it and ask Gemini.
  req.on("end", async function () {
    if (tooBig) return;

    // Turn the text into an object, like response.json() does in your page.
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

    // Take "message" (and "system", if sent) from the body. Anything else becomes "".
    const message =
      typeof input.message === "string" ? input.message.trim() : "";
    const system = typeof input.system === "string" ? input.system.trim() : "";

    // Empty or too long? Send a 400 with a message that says why.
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

    // Everything looks good: ask Gemini, then send back only the answer.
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
      // Success! The page gets { reply: "..." } and never the key.
      return sendJson(res, 200, { reply: result.reply }, corsOrigin);
    } catch (error) {
      // Couldn't reach Google at all (network trouble).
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

// Start listening for requests. These lines show up in Render's Logs.
server.listen(PORT, function () {
  console.log(`proxy-key listening on port ${PORT}`);
  console.log("Key set:", API_KEY ? "yes" : "NO");
  console.log("Allowed pages:", allowedOrigins.join(", "));
});
