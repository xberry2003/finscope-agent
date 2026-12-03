type Binding = { host: string; port: number };
export const bindings: Record<"web" | "agent" | "finance", Binding>;
export function origin(binding: Binding): string;
export function financialConnection(): { baseUrl: string; timeoutMs: number };
