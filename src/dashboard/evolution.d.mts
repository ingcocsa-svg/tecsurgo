export type State53 = 'partial' | 'open' | 'closed' | 'missing'
export type Point53 = {real:number, goal:number}
export type Month53 = {month:string, state:State53, values:(Point53|null)[]}
export type Options53 = {
  end: string
  history: Month53[]
  full: boolean
  state?: { range:string, visible:number[], month?:string }
  large?: boolean
  expand?: ()=>void
  onDetail: (month:string,module:number|null)=>void
  onHistory: (rows:Month53[], visible:number[])=>void
}
export function mountEvolution(host:HTMLElement,config:Options53):()=>void
export function window53(history:Month53[],end:string,range:string):Month53[]
export function delta53(rows:Month53[],i:number,j:number):number|null
