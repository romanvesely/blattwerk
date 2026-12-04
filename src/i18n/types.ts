/** A German (or other) area file: exactly the keys of the English one. */
export type Strings<T> = { readonly [K in keyof T]: string }
