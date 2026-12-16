import {Directory} from './ActivityDirectory'
import {useContext,useId} from 'react'
import type {Catalog} from './types'
const options:Record<string,string[]>={
  "Emergencias": [
    "Atención FONOLUZ",
    "Cambio de Tapas",
    "Catastro Puntos Apagado",
    "Emergencia Reclamos AP",
    "Emergencia Reclamos SP",
    "Emergencia Redes BT",
    "Emergencia Redes MT",
    "Retiro de Conexión",
    "Servicio Sala Base AP"
  ],
  "Mantto. BT": [
    "Inspección y Adecuación de Mástiles",
    "Cimentación (Encofrado) de Poste Acc.",
    "Enderezado de Poste Acc.",
    "Profundizado de Poste Acc.",
    "Retiro de Poste Accesible",
    "Traslado de Poste Accesible",
    "Cimentación de Poste Inacc.",
    "Enderezado de Poste Inacc.",
    "Profundizado de Poste Inacc.",
    "Retiro de Poste Inaccesible",
    "Traslado de Poste Inaccesible",
    "Cambio de Pastorales",
    "Cambio Piercing",
    "Cambio de Poste Acc.",
    "Cambio de Poste Acc. Prioritario",
    "Cambio de Poste Acc. RT 200",
    "Cambio de Poste Inacc. (Cabria)",
    "Cambio de Poste Inacc. (Vientos)",
    "Cambio de Poste Inacc. Prioritario (Cabria)",
    "Cambio de Poste Inacc. Prioritario (Vientos)",
    "Cambio de Poste Inacc. RT200 (Cabria)",
    "Cambio de Poste Inacc. RT200 (Vientos)",
    "Programa de catastros eléctricos en llaves BT",
    "Catastro Estructuras BT",
    "Catastro PAT - BT",
    "Mantto Correctivo Mayor MI",
    "Mantto Correctivo Menor Especializado",
    "Mantto Correctivo Menor MD",
    "Mantto Correctivo Menor MD - Programas Masivos",
    "Mantto Correctivo Menor MI",
    "Programa de medición de electrizamiento en postes",
    "Programa de detección de fugas a tierra",
    "Adecuación BT6",
    "Mantenimiento de conexiones aéreas",
    "Mantenimiento de conexiones subterráneas",
    "Normalización de conexiones con compromiso de pago",
    "Mantto Preventivo MD",
    "Mantto Preventivo MI",
    "Medición de DMS BT",
    "Reemplazo de medidor Procedimiento 227",
    "Reemplazo de medidores por mantenimiento, reclamo y Emergencia",
    "Cambio de caja RBT",
    "Reforma Mantto - Cambio de cable de salida",
    "Reforma Mantto - En el recorrido Aéreo",
    "Reforma Mantto - En el recorrido Subterráneo",
    "Rehabilitación de poste BT",
    "Rehabilitación de poste BT (C/Grúa)",
    "Rehabilitación de poste BT Prioritario",
    "Rehabilitación de poste BT Prioritario (C/Grúa)",
    "Rehabilitación de poste BT RT 200",
    "Rehabilitación de poste BT RT 200 (C/Grúa)",
    "Renovación de Redes BT",
    "Renovación PAT - BT",
    "Instalación, reparación o adecuación de retenidas",
    "Trabajos Menores",
    "Trazado y Bobinado de Redes en BT"
  ],
  "Obras BT": [
    "Adecuación de Medidor",
    "Calidad AP",
    "Calidad de Producto",
    "Cambio de Luminarias",
    "Cambio de medidor Indirecto",
    "Cambio de medidor Inteligente",
    "Cambio de medidor por antigüedad",
    "Conexiones de Rutina - Banco de Medidores con Maxímetro",
    "Conexiones de Rutina - Banco de Medidores sin Maxímetro",
    "Conexiones de Rutina - Con Maxímetro",
    "Conexiones de Rutina - Sin Maxímetro",
    "Conexiones Masivas",
    "Conexiones de Rutina SPC",
    "Iluminancia y Luminancia",
    "Instalación de equipos registradores",
    "Instalación de gabinetes RTU",
    "Electrificación Masiva BT",
    "Electrificación Masiva MT",
    "Cambio de Medidor Indirecto - CNR",
    "Cortes y reconexiones (MD/MI)",
    "Cuadrilla multifunción y obras civiles por CNR",
    "Focalización por CNR",
    "Inspección de suministros en BT por CNR",
    "Lectura de maxímetros",
    "Lectura de medición concentrada",
    "Mantto - Telemedida",
    "Normalización y lectura de Totalizadores y AP",
    "Reemplazo de medidores X CNR - Cuadrilla de costo fijo",
    "Puesta en Servicio - Reforma BT",
    "Afectaciones BT",
    "Conexiones con reforma BT",
    "Reforma de Redes (TD)",
    "Digitación de medidores.",
    "Inspección de Obras",
    "Toma de Tiempo de Obras",
    "Verificación de cumplimiento de requisitos - Conexiones",
    "Verificación de Cumplimiento de Requisitos - Proyectos BT"
  ],
  "Mantto. MT": [
    "Cableado de Protección de Gabinetes",
    "Seguimiento de Obras - SEDAPAL y CALIDDA",
    "Catastro Estructuras MT",
    "Catastro PAT - MT",
    "Inspección DMS Completa",
    "Inspección Visual de SED - CONV.",
    "Instalación de puntos de anclaje",
    "Instalación de rieles",
    "Lavado de estructuras",
    "Limpieza SED",
    "Maniobra SED",
    "Cambio de Poste accesible MT",
    "Cambio de Poste Inaccesible MT",
    "Maniobra Redes MT",
    "Poda de árboles en redes",
    "Reforzamiento de postes de MT en caliente",
    "Renovación PAT - MT",
    "Renovación PAT - SED CONV.",
    "Mantenimiento de Sistemas Auxiliares",
    "Termografía MT - Redes",
    "Trabajos Menores Redes",
    "Trabajos Menores SED CONV."
  ],
  "Obras MT": [
    "Cambio de transformadores en SSEE",
    "Equipamiento SED - Convencional",
    "Telemando",
    "Cambio de transformadores en SED aéreas o pedestales",
    "Puesta en Servicio - Reforma MT",
    "Construcción de Buzones MT",
    "Construcción SED",
    "Afectaciones Aéreas MT",
    "Afectaciones Mixtas MT",
    "Afectaciones Subterráneas MT",
    "Conexiones de BT con reforma MT",
    "Instalación y cambio de PMI / PMS (Pr)",
    "Reforma de Redes Aéreas MT",
    "Reforma de Redes Mixtas MT",
    "Reforma de Redes Subterráneas MT",
    "Soterrado",
    "Telecomunicaciones"
  ],
  "Transmisión": [
    "Mantenimiento Transmisión",
    "Proyectos Transmisión"
  ],
  "Digitalización de planos": [
    "Digitalización De Planos"
  ],
  "Previstos": [
    "Previsto"
  ]
}
const key=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^MANTENIMIENTO/,'MANTTO').replace(/^EMERGENCIAS?YALUMBRADOPUBLICO$/,'EMERGENCIAS')
export function departmentOptions(name:string){
 const id=Object.keys(options).find(k=>key(k)===key(name))
 return id?options[id]:[]
}

const normalizeName=(v:string)=>v.trim().replace(/\s+/g,' ').toLocaleLowerCase('es')
export function suggestions(department:string,departmentId:string|null|undefined,catalog:Catalog[]){
 if(!departmentId)return []
 const rows=new Map(departmentOptions(department).map(name=>[normalizeName(name),name] as const))
 const local=catalog.filter(c=>c.department_id===departmentId&&['actividad','servicio'].includes(c.kind))
 for(const c of local)rows.delete(normalizeName(c.name))
 for(const c of local)if(c.active&&c.name.trim())rows.set(normalizeName(c.name),c.name)
 return Array.from(rows.values()).sort((a,b)=>a.localeCompare(b,'es'))
}

type Props={listId?:string;department:string;departmentId?:string|null;catalog:Catalog[];value:string;onPick:(v:string)=>void;label:string;required?:boolean}
export default function DepartmentActivity({listId,department,departmentId,catalog,value,onPick,label,required=false}:Props){
 const fallbackId=useId()
 const id=listId||fallbackId
 const directory=useContext(Directory)
 const controls=new Set(directory.filter(r=>r.active&&!r.control_id&&r.department_id===departmentId).map(r=>r.id))
 const rows=directory.length
  ?directory.filter(r=>r.active&&r.department_id===departmentId&&r.control_id&&controls.has(r.control_id)).map(r=>r.name)
  :suggestions(department,departmentId,catalog)
 return <>
  <input type="text" list={id} autoComplete="off" aria-label={label} required={required}
   placeholder="Selecciona o escribe la actividad" value={value} onChange={event=>onPick(event.currentTarget.value)}/>
  <datalist id={id}>{rows.map(name=><option key={name} value={name}/>)}</datalist>
  {value?.trim()&&!rows.some(name=>normalizeName(name)===normalizeName(value))&&<small>Actividad ingresada manualmente.</small>}
  <small>{rows.length?'Si tu actividad no aparece, escríbela aquí.':'Sin sugerencias para tu departamento. Puedes escribir la actividad.'}</small>
 </>
}
