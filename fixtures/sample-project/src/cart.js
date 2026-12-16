import { price } from './price.js';
import chalk from 'chalk';
const url = process.env.DATABASE_URL;
const port = config.server.port;
const other = process.env[someName];
export const sum = (items) => items.reduce((n, i) => n + price(i), 0);
