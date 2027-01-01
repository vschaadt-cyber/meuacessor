export function encryptToken(token: string, userId: string): string;
export function decryptToken(value: string, userId: string): string;
export function revokeToken(token: string): Promise<boolean>;
