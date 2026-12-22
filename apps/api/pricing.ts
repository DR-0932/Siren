// Keep the locked preview and reminder email on the same rupee amount.
export function starterPrice() {
  const price = process.env.STARTER_INR ?? "14.99";
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(price)) {
    throw new Error(
      "STARTER_INR must be a rupee amount with up to two decimal places",
    );
  }
  return price;
}
