import {navigationIntent,validateWebsiteUrl,needsConfirmation,type NavigationAction} from '../lib/navigation';

export {navigationIntent as explicitWebsiteRequest};
export class BrowserNavigation {
 private executed=new Set<string>();
 private lastClick?:{id:string;at:number};
 constructor(private open=(url:string)=>window.open(url,'_blank','noopener,noreferrer'),private confirm=(message:string)=>window.confirm(message)){}
 request(action:NavigationAction,userActivation:boolean,confirmed=false):NavigationAction {
  const url=validateWebsiteUrl(action.url);
  if(this.executed.has(action.id))return {...action,status:'requested'};
  const review=action.confirmation||needsConfirmation(url);
  if(review&&!userActivation)return {...action,url,status:'ready'};
  if(review&&!confirmed&&!this.confirm(`Open this destination in a new tab?\n\n${url}`))return {...action,status:'cancelled'};
  this.executed.add(action.id);
  try {this.open(url);return {...action,url,status:'requested'};}catch {this.executed.delete(action.id);return {...action,url,status:'ready'};}
 }
 allowLink(action:NavigationAction,explicitRetry=false):boolean {
  validateWebsiteUrl(action.url);
  if(this.lastClick?.id===action.id&&Date.now()-this.lastClick.at<1500)return false;
  if(this.executed.has(action.id)&&!(explicitRetry&&action.status==='requested'))return false;
  if((action.confirmation||needsConfirmation(action.url))&&!this.confirm(`Open this destination in a new tab?\n\n${action.url}`))return false;
  this.lastClick={id:action.id,at:Date.now()};this.executed.add(action.id);return true;
 }
 // A blocked/unconfirmed request can be retried only by an explicit new click.
 retryLink(action:NavigationAction):NavigationAction {this.executed.delete(action.id);return {...action,status:'ready'};}
}
