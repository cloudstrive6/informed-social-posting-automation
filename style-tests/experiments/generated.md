# Long cinematic review, private only

Use the normal test long topic selection, budget, begin and restore steps. With the selected test piece in FLAT_DIR outside the checkout and the existing subscription environment active, run `npx tsx src/flat/cli.ts cinematic sample --generate` instead of the normal voice and release stages. This uses the same writer and medical review as the producer. Do not use the regular flat workflow as a no-cost test. Its next job can call Gemini. No change to scheduling is required or made by this command.

To reuse a verified checkpoint without model calls omit --generate. Omit sample to encode all frames. Provide installed kit Playwright, FFmpeg and the pinned style-tests/hsd Three.js dependencies as in the pilot. The sample encodes isolated frames for inspection and is not a continuous movie. Keep the new review directory private. The renderer receives a script, estimated timing and a shot plan on stdin. It has no publishing or archive step. Never upload the directory as an artifact.

This is an animatic. Matching neutral room shots use the V3 director. The kit handles other shots, captions and warnings. A failed process invalidates any partial file. No preview is a master, a release receipt, a durable archive or evidence of measured narration timing. Require the normal production checks on the finished master before scheduling anything.

Offline checks from the project root with local dependencies:
- `node --import tsx scripts/flat-make-selftest.ts --fast "--only=^long builder: a long video"`
- `node --import tsx scripts/cinematic-selftest.ts` uses synthetic text and temporary output.
- `node --import tsx scripts/flat-release-selftest.ts` uses fake requests and local repositories.
