export type DocumentNumberMode = 'manual' | 'serial';

export function getNextDocumentNumber(lastNumber: string): string {
  const parts = lastNumber.trim().split('/');
  if (parts.length < 2) {
    throw new Error('Enter a document number with a serial section before switching to serial mode');
  }

  const serialIndex = parts.length - 2;
  const serialMatch = parts[serialIndex].match(/^([A-Za-z]*)(\d+)$/);
  if (!serialMatch) {
    throw new Error('The document number must contain a numeric serial before the year section');
  }

  const nextSerial = (Number(serialMatch[2]) + 1).toString().padStart(serialMatch[2].length, '0');
  parts[serialIndex] = `${serialMatch[1]}${nextSerial}`;
  return parts.join('/');
}
