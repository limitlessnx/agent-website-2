export function readInspectionConfirmationPilot(env: Record<string,string|undefined>, now?: number):
  { organizationId: string; inspectionId: string; customerId: string; expires: number } | null;
export function verifiedMetaInbound(input: {event: {customer_phone?: unknown; payload?: {phoneNumberId?: unknown;timestamp?: unknown} | null;message?: unknown} | null; senderId:string;phone:string;now?:number}): string | null;
export function runPreparedInspectionConfirmation(deps: {
  claim: () => Promise<boolean>;
  submit: () => Promise<{providerMessageId?:string|null}>;
  finish: (result: {status:"accepted"|"failed"|"unknown";providerMessageId?:string;errorCode?:string|null}) => Promise<void>;
}): Promise<{status:"not_claimed"|"accepted"|"failed"|"unknown"}>;
export function inspectionConfirmationDeliveryLabel(attempt: string, receipt?: string): string | null;
