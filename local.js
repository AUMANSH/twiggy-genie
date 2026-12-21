import app from "./api/index.js";
import express from "express";
if (process.argv.includes("--production")) {
  app.use(express.static("dist"));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT || 3000);
app.listen(port, "127.0.0.1", () =>
  console.log("Twiggy Genie on http://127.0.0.1:" + port),
);
