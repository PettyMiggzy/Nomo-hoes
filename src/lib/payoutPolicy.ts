export function isFridayUtc(date: Date): boolean {
  return date.getUTCDay() === 5;
}
