// Bounded UI-only status polling. Never creates a new payment or retrieves provider facts.
export const PAYMENT_STATUS_MAX_CHECKS=20;
export function paymentStatusDelay(checks:number){return checks<6?5000:15000;}
