/*
 Copyright 2021 The CloudEvents Authors
 SPDX-License-Identifier: Apache-2.0
*/

import "mocha";
import { expect } from "chai";

import { emitterFor, httpTransport, withRetry } from "../../src";
import { fixture } from "./emitter_factory_test";
import { transportErrorFrom, withServer } from "./http_transport_test";

describe("HTTP transport timeout", () => {
  it("Rejects with a timeout when no response arrives in time", async () => {
    await withServer(() => undefined, async (url) => {
      const emit = emitterFor(httpTransport(url, { timeout: 50 }));
      const error = await transportErrorFrom(emit(fixture));

      expect(error.kind).to.equal("timeout");
      expect(error.response).to.equal(undefined);
      expect((error.cause as Error)?.name).to.equal("TimeoutError");
    });
  });

  it("Reports a caller's signal as an abort when it ends the send first", async () => {
    await withServer(() => undefined, async (url) => {
      const emit = emitterFor(httpTransport(url, { timeout: 10_000 }));
      const error = await transportErrorFrom(emit(fixture, { signal: AbortSignal.timeout(50) }));

      expect(error.kind).to.equal("aborted");
      expect((error.cause as Error)?.name).to.equal("TimeoutError");
    });
  });

  it("Resolves with bodyError when the timeout ends a 2xx body", async () => {
    await withServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.write("partial");
    }, async (url) => {
      const emit = emitterFor(httpTransport(url, { timeout: 50 }));
      const result = await emit(fixture);

      expect(result.response.status).to.equal(200);
      expect((result.bodyError as Error)?.name).to.equal("TimeoutError");
    });
  });

  it("Retries a timed-out send with a fresh timeout", async () => {
    let requests = 0;

    await withServer((_request, response) => {
      if (++requests > 1) {
        response.writeHead(204);
        response.end();
      }
    }, async (url) => {
      const emit = withRetry(emitterFor(httpTransport(url, { timeout: 50 })), { retryDelay: () => 0 });
      const { response } = await emit(fixture);

      expect(response.status).to.equal(204);
      expect(requests).to.equal(2);
    });
  });

  it("Does not retry when the caller's signal ends an attempt", async () => {
    let requests = 0;

    await withServer(() => {
      requests++;
    }, async (url) => {
      const emit = withRetry(emitterFor(httpTransport(url, { timeout: 10_000 })), { retryDelay: () => 0 });
      const error = await transportErrorFrom(emit(fixture, { signal: AbortSignal.timeout(50) }));

      expect(error.kind).to.equal("aborted");
      expect(requests).to.equal(1);
    });
  });
});
