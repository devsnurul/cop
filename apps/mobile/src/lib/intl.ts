/**
 * Hermes, the engine inside the app, refuses a BigInt in Intl.NumberFormat.format, and the shared money helpers pass one.
 * This writes whole numbers the way Bangladesh does, 12,34,567, which is all those helpers ask for. Import it first.
 */
export const groupWhole = (value: bigint) => value.toString().replace(/\B(?=(\d\d)*\d{3}$)/g, ",");

const original = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, "format");
Object.defineProperty(Intl.NumberFormat.prototype, "format", {
  configurable: true,
  get(this: Intl.NumberFormat) {
    const native = (original?.get ? original.get.call(this) : (original?.value as Intl.NumberFormat["format"]).bind(this)) as (value: unknown) => string;
    return (value: unknown) => (typeof value === "bigint" ? groupWhole(value) : native(value));
  },
});
