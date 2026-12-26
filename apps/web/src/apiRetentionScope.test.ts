import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadAttachmentPreviewRetentionState,
  loadAttachmentPreviewRetentionDryRunScheduleState
} from "./apiRetentionState.js";
import {
  readyAttachmentPreviewRetention as preview,
  readyAttachmentPreviewRetentionSchedule as schedule
} from "./surfaceReadiness.retentionFixtures.js";

afterEach(() => vi.restoreAllMocks());

describe("launch-scoped retention", () => {
  it("rejects foreign launches, projects, mutable and unredacted payloads", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    for (const id of [preview.launch.id, "other-launch"]) {
      for (const projectId of [preview.launch.projectId, "other-project"]) {
        for (const redacted of [true, false]) {
          for (const mutation of [true, false]) {
            const access = { ...preview.access, redacted, mutation };
            fetchMock
              .mockResolvedValueOnce(Response.json({ ...preview, access }))
              .mockResolvedValueOnce(Response.json({ ...schedule, access }));
            const responses = [
              await loadAttachmentPreviewRetentionState(projectId, undefined, id),
              await loadAttachmentPreviewRetentionDryRunScheduleState(projectId, undefined, id)
            ];
            const accept =
              redacted &&
              !mutation &&
              id === preview.launch.id &&
              projectId === preview.launch.projectId;
            for (const response of responses) {
              if (accept) expect(response).toHaveProperty("data");
              else {
                expect(response.state).toBe("error");
                expect(response).not.toHaveProperty("data");
              }
            }
          }
        }
      }
    }
  });
});
