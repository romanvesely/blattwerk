// Libraries without their own types; used only through the narrow interfaces in diagrams.ts.
declare module 'raphael' {
  const Raphael: unknown
  export default Raphael
}
declare module 'underscore' {
  const _: unknown
  export default _
}
declare module '@rokt33r/js-sequence-diagrams/dist/sequence-diagram-raphael.js' {
  const Diagram: unknown
  export default Diagram
}
