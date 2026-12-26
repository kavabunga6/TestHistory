export const maxRunCases = 10_000;

export const maxFileBytes = 5 * 1024 * 1024;
export const maxTotalBytes = 10 * 1024 * 1024;
export const maxFiles = 10;
export const caseFileId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const invalidFileName = /[\\/:|\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
export const mime = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;
