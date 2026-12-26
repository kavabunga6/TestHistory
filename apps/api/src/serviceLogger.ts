type LogMessage = {
  (message: string): void;
  (context: Record<string, unknown>, message: string): void;
};

export type WarningLogger = { warn: LogMessage };
export type ServiceLogger = WarningLogger & { error: LogMessage };
