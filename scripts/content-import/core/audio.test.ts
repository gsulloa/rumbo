import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { blobPathname, sha256File } from "./audio.ts";

describe("audio", () => {
  it("blobPathname usa los 8 primeros hex del sha256", () => {
    assert.equal(
      blobPathname("catedral-de-valencia", "long", "ba7816bf8f01cfea414140de5dae2223"),
      "audio/catedral-de-valencia/long-ba7816bf.mp3",
    );
  });

  it("sha256File calcula el hash hex", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rb3-audio-"));
    try {
      const file = join(dir, "a.bin");
      await writeFile(file, "abc");
      assert.equal(
        await sha256File(file),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
