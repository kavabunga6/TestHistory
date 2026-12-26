import { formatFileSize } from "./unitFormatters.js";

import { workspaceText } from "./i18n/workspaceText.js";

import type {
  ArtifactPreviewDescriptor,
  ResultAttachment,
  ResultParameter,
  ResultTrace,
  ScenarioStep
} from "./m1WorkspaceTypes.js";
import type {
  ApiAttachmentReadModel,
  ApiParameterReadModel,
  ApiResultStepReadModel,
  ApiStatusDetailsReadModel
} from "./m1WorkspaceApiTypes.js";

export const PREVIEW_MAX_BYTES = 4096;

export function mapApiSteps(steps: ApiResultStepReadModel[] | undefined): ScenarioStep[] {
  if (!steps?.length) {
    return [];
  }

  return steps.map((step) => {
    const trace = mapTrace(step.statusDetails);
    return {
      name: step.name,
      status: step.status ?? "passed",
      duration: formatStepDuration(step),
      ...(trace !== undefined ? { trace } : {}),
      attachments: mapAttachments(step.attachments),
      steps: mapApiSteps(step.steps)
    };
  });
}

export function formatDuration(durationMs: number | undefined): string {
  if (durationMs === undefined) {
    return "n/a";
  }
  if (durationMs < 1_000) {
    return `${durationMs}ms`;
  }
  return `${(durationMs / 1_000).toFixed(2)}s`;
}

function formatStepDuration(step: ApiResultStepReadModel): string {
  if (step.start === undefined || step.stop === undefined) {
    return "n/a";
  }
  return formatDuration(Math.max(0, step.stop - step.start));
}

export function mapParameters(parameters: ApiParameterReadModel[] | undefined): ResultParameter[] {
  return (parameters ?? [])
    .filter((parameter) => parameter.mode !== "hidden" && parameter.name?.trim())
    .map((parameter) => {
      const name = parameter.name!;
      const masked = parameter.masked === true || parameter.mode === "masked";

      return {
        name,
        value: masked ? "[redacted]" : stringifyParameterValue(parameter.value),
        ...(parameter.excluded !== undefined ? { excluded: parameter.excluded } : {}),
        ...(masked ? { masked: true } : {})
      };
    });
}

export function mapAttachments(
  attachments: ApiAttachmentReadModel[] | undefined
): ResultAttachment[] {
  return (attachments ?? [])
    .filter((attachment) => attachment.name !== undefined && attachment.name !== "")
    .map((attachment) => {
      const preview = mapAttachmentPreview(attachment.preview);

      return {
        name: attachment.name!,
        mediaType: attachment.type ?? "application/octet-stream",
        size: formatFileSize(attachment.size),
        source: attachment.source ?? attachment.name!,
        retained: true,
        ...(attachment.previewUrl !== undefined ? { previewUrl: attachment.previewUrl } : {}),
        ...(preview !== undefined ? { preview } : {})
      };
    });
}

function mapAttachmentPreview(
  preview: ArtifactPreviewDescriptor | undefined
): ArtifactPreviewDescriptor | undefined {
  if (preview === undefined) {
    return undefined;
  }

  const base = {
    id: preview.id,
    artifactId: preview.artifactId,
    kind: preview.kind,
    flavor: preview.flavor,
    support: preview.support,
    status: preview.status,
    reason: preview.reason,
    originalBytes: preview.originalBytes,
    previewBytes: preview.previewBytes,
    maxPreviewBytes: preview.maxPreviewBytes,
    ...(preview.contentType !== undefined ? { contentType: preview.contentType } : {}),
    sha256: preview.sha256,
    safety: {
      descriptorVersion: 1 as const,
      bounded: true as const,
      pathIncluded: false as const,
      storageKeyIncluded: false as const,
      rawPayloadIncluded: false as const,
      blobIncluded: false as const,
      signedUrlIncluded: false as const,
      redactionApplied: preview.safety.redactionApplied
    }
  };

  if (preview.body.type === "redacted-text") {
    return {
      ...base,
      body: {
        type: "redacted-text",
        encoding: "utf8",
        value: preview.body.value.slice(0, PREVIEW_MAX_BYTES),
        lineCount: preview.body.lineCount,
        truncated: preview.body.truncated || preview.body.value.length > PREVIEW_MAX_BYTES,
        redacted: preview.body.redacted
      }
    };
  }

  if (preview.body.type === "image-metadata") {
    return {
      ...base,
      body: {
        type: "image-metadata",
        mediaType: preview.body.mediaType,
        inline: false,
        downloadRequired: true
      }
    };
  }

  return {
    ...base,
    body: { type: "metadata-only" }
  };
}

export function mapTrace(
  statusDetails: ApiStatusDetailsReadModel | undefined
): ResultTrace | undefined {
  if (statusDetails?.message === undefined && statusDetails?.trace === undefined) {
    return undefined;
  }

  return {
    message: statusDetails.message ?? workspaceText.failureDetails,
    stack: (statusDetails.trace ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  };
}

function stringifyParameterValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (typeof value === "string") {
    return value;
  }

  return JSON.stringify(value);
}
