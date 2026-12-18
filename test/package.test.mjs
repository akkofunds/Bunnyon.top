import test from "node:test";
import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";

test("Vercel publishes the video test as the only homepage", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.legacy.json", import.meta.url), "utf8"));
  assert.equal(config.outputDirectory, "stream-site");
  assert.equal(config.buildCommand, null);
  assert.deepEqual(config.regions, ["iad1"]);
  assert.equal(config.functions, undefined);
  assert.deepEqual(config.redirects, [{source:"/stream-test.html", destination:"/", permanent:false}]);
  const output = new URL("../stream-site/", import.meta.url);
  assert.deepEqual((await readdir(output)).sort(), ["controls.js","index.html","stream-test.css","stream-test.js"]);
  const html = await readFile(new URL("index.html", output), "utf8");
  assert.match(html, /<h1>Stream test<\/h1>/);
  assert.doesNotMatch(html, /<iframe\b|<form\b|<script[^>]+src=["']https?:/i);
  const headers = Object.fromEntries(config.headers[0].headers.map(({key,value})=>[key,value]));
  assert.equal(headers["Referrer-Policy"], "no-referrer");
  assert.match(headers["Content-Security-Policy"], /frame-src 'none';/);
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
});
