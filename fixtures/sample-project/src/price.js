export const price = (item) => item.total * Number(process.env.TAX_RATE);
