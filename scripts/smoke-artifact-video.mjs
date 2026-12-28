// Exercise a native video element, scoped playback cookie and revoked session
// against the built app and a temporary loopback API. No external media or accounts.
import assert from "node:assert/strict";
import { withLocalDesktop } from "./local-desktop-fixture.mjs";

async function browserStep(name, task) {
  let deadline;
  try {
    const timedOut = new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error("Timed out during " + name)), 15_000);
    });
    return await Promise.race([task, timedOut]);
  } finally {
    clearTimeout(deadline);
  }
}

async function makeClip() {
  if (!MediaRecorder.isTypeSupported("video/webm;codecs=vp8"))
    throw new Error("Missing browser VP8 encoder");
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 270;
  const draw = canvas.getContext("2d");
  const stream = canvas.captureStream(24);
  try {
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8" });
    const frames = [];
    const done = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => frames.push(event.data);
      recorder.onstop = resolve;
      recorder.onerror = reject;
    });
    recorder.start();
    for (let i = 0; i < 36; i++) {
      draw.fillStyle = "#12213c";
      draw.fillRect(0, 0, 480, 270);
      draw.fillStyle = "#eaf1ff";
      draw.font = "bold 24px sans-serif";
      draw.fillText("TestHistory", 32, 72);
      draw.font = "20px sans-serif";
      draw.fillText("Frame " + (i + 1), 32, 144);
      draw.fillStyle = "#6a9dff";
      draw.fillRect(32, 190, (416 * (i + 1)) / 36, 10);
      await new Promise((resolve) => setTimeout(resolve, 45));
    }
    recorder.stop();
    await done;
    const bytes = new Uint8Array(await new Blob(frames).arrayBuffer());
    let binary = "";
    for (const value of bytes) binary += String.fromCharCode(value);
    return btoa(binary);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

await withLocalDesktop(async ({ app, store, origin, page, post, project, secret, session }) => {
  const encoded = await browserStep("recording", page.evaluate(makeClip));
  const bytes = Buffer.from(encoded, "base64");
  assert.ok(bytes.length > 128);
  const launch = await post(
    "projects/" + project.id + "/launches",
    { name: "Playback smoke" },
    secret
  );
  const file = "sample.webm";
  const result = {
    uuid: "clip",
    name: "Video preview",
    status: "passed",
    start: 100,
    stop: 200,
    attachments: [{ name: "Sample WebM", type: "video/webm", source: file }]
  };
  const upload = await post(
    "launches/" + launch.id + "/results/json",
    {
      files: [
        { path: "clip-result.json", content: JSON.stringify(result) },
        { path: file, contentEncoding: "base64", content: encoded }
      ]
    },
    secret
  );
  assert.equal(upload.job.importedResults, 1);
  await post("launches/" + launch.id + "/close", {}, secret);
  assert.equal(
    [...store.artifacts.values()].find((item) => item.path === "sample.webm")?.originalBytes,
    bytes.length
  );
  const ranges = [];
  page.on("response", (response) => {
    if (response.url().endsWith("/playback") && response.request().resourceType() === "media")
      ranges.push({ status: response.status(), range: response.headers()["content-range"] });
  });
  await page.goto(origin + "/#launch/" + launch.id + "/result/clip/attachments");
  const open = page.locator(".launches-reference-attachment-actions button").first();
  await open.click();
  const player = page.locator("video.attachment-viewer__media");
  await player.waitFor();
  await browserStep(
    "playback",
    player.evaluate(async (video) => {
      video.muted = true;
      await video.play();
    })
  );
  await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0.3);
  const source = await player.evaluate((video) => {
    video.pause();
    video.currentTime = 0.1;
    return video.currentSrc;
  });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return (
      video &&
      !video.seeking &&
      Math.abs(video.currentTime - 0.1) < 0.05 &&
      video.videoWidth === 480
    );
  });
  const path = new URL(source).pathname;
  assert.ok(/^\/api\/v1\/artifacts\/[a-f0-9]{64}\/playback$/.test(path));
  assert.equal(source, origin + path);
  assert.ok(ranges.some((r) => r.status === 206 && r.range?.endsWith("/" + bytes.length)));
  const part = await page.evaluate(async (url) => {
    const response = await fetch(url, {
      headers: { range: "bytes=13-85" },
      signal: AbortSignal.timeout(10000)
    });
    return {
      status: response.status,
      range: response.headers.get("content-range"),
      bytes: [...new Uint8Array(await response.arrayBuffer())]
    };
  }, source);
  assert.deepEqual(part, {
    status: 206,
    range: "bytes 13-85/" + bytes.length,
    bytes: [...bytes.subarray(13, 86)]
  });
  await page.keyboard.press("Escape");
  await player.waitFor({ state: "detached" });
  const revoke = await app.inject({
    method: "DELETE",
    url: "/api/v1/auth/sessions/current",
    headers: { authorization: "Bearer " + session.token }
  });
  assert.ok(
    revoke.statusCode >= 200 && revoke.statusCode < 300,
    "Revoke HTTP " + revoke.statusCode
  );
  assert.equal(
    await page.evaluate(
      async (url) =>
        (
          await fetch(url, {
            headers: { range: "bytes=13-85" },
            signal: AbortSignal.timeout(10000)
          })
        ).status,
      source
    ),
    403
  );
  console.log(
    "Video smoke passed: native playback, seek, exact HTTP 206 bytes, modal cleanup and HTTP 403 after revocation."
  );
});
