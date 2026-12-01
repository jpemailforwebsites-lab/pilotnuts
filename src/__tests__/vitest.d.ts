declare module "vitest" {
  interface Assertion {
    toBe(expected: unknown): void;
    toBeNull(): void;
    toBeGreaterThan(n: number): void;
    not: Assertion;
  }
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void): void;
  export function expect(value: unknown): Assertion;
}
