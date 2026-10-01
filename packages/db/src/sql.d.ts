// Allow importing .sql files as raw strings (Vite `?raw`).
declare module "*.sql?raw" {
  const content: string;
  export default content;
}
