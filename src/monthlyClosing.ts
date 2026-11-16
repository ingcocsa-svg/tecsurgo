import {closingDeadline,type CalendarDay} from './operationalPolicyDraft';

// Preview only. Enabling enforcement requires a separately reviewed backend rule.
export type ClosingConfiguration={mode:'disabled'|'preview';workingDays:number;timeZone:'America/Lima';calendarVersion:string};
export type ClosingException={ownerId:string;month:string;until:string;approvedBy:string;reason:string;approvalId:string};
export const defaultClosingConfiguration:ClosingConfiguration={mode:'disabled',workingDays:3,timeZone:'America/Lima',calendarVersion:''};
export function previewClosing(config:ClosingConfiguration,month:string,calendar:CalendarDay[],ownerId:string,exceptions:ClosingException[]=[],now=new Date()){
 if(config.mode==='disabled')return {enforced:false,deadline:null,wouldBeClosed:false};
 if(config.mode!=='preview'||config.timeZone!=='America/Lima'||!config.calendarVersion.trim())throw new Error('Falta una configuración de calendario revisada.');
 let deadline=closingDeadline(month,calendar,config.workingDays);
 for(const exception of exceptions){
  if(exception.ownerId!==ownerId||exception.month!==month)continue;
  if(!exception.approvalId||!exception.approvedBy||exception.approvedBy===ownerId||exception.reason.trim().length<10||!exception.until.endsWith('-05:00')||!Number.isFinite(Date.parse(exception.until)))throw new Error('Excepción sin aprobación independiente verificable.');
  if(Date.parse(exception.until)>Date.parse(deadline))deadline=exception.until;
 }
 return {enforced:false,deadline,wouldBeClosed:now.getTime()>Date.parse(deadline)};
}
