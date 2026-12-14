import test from 'node:test';
import assert from 'node:assert/strict';
import {knownWebsites,matchesRequest,searchOffer,directNavigation,navigationIntent,validateWebsiteUrl,needsConfirmation,resolveNavigation,searchUrl} from '../src/lib/navigation';
import {BrowserNavigation,explicitWebsiteRequest} from '../src/services/BrowserNavigation';
test('only explicit requests dispatch, including delayed voice and AI results',()=>{
 for(const text of ['OpenAI is useful','Opening hours for Gmail','Do not open YouTube','Open Gmail? No, cancel','Tell me about GitHub'])assert.equal(explicitWebsiteRequest(text),false);
 const opened:string[]=[];
 const controller=new BrowserNavigation(url=>{opened.push(url);return null},()=>assert.fail('unexpected confirmation'));
 for(const command of ['Open Gmail','Elaina, open YouTube.','Open https://example.com/docs']){
  assert.equal(explicitWebsiteRequest(command),true);
  const first=controller.request(directNavigation(command)!,false);
  assert.equal(first.status,'requested');
  controller.request(first,false);
 }
 assert.equal(opened.length,3);
 const sensitive=resolveNavigation('openWebsite',{url:'https://intranet.local'});
 assert.equal(controller.request(sensitive,false).status,'ready');
 assert.equal(opened.length,3);
 const blocked=new BrowserNavigation(()=>{throw Error('blocked')});
 const fallback=blocked.request(directNavigation('Open Google')!,false);
 assert.equal(fallback.status,'ready');assert.equal(blocked.allowLink(fallback,true),true);
 assert.equal(blocked.allowLink(fallback,true),false);
});
test('direct text/recorded-transcript routes cover known sites, custom HTTPS and encoded searches',()=>{
 for(const [command,host] of [['Open YouTube.','www.youtube.com'],['Open my Gmail','mail.google.com'],['Open GitHub','github.com'],['Open Instagram','www.instagram.com'],['Open my Vercel dashboard','vercel.com'],['Open https://example.com/docs','example.com']])assert.equal(new URL(directNavigation(command)!.url).hostname,host);
 for(const [command,key,value] of [['Search Google for Python courses','q','Python courses'],['Find relaxing music on YouTube','search_query','relaxing music'],['Search Google Maps for restaurants','query','restaurants']])assert.equal(new URL(directNavigation(command)!.url).searchParams.get(key),value);
 assert.equal(new URL(searchUrl('searchGoogle','C++ & tea #1')).searchParams.get('q'),'C++ & tea #1');
 assert.equal(directNavigation('Open the purple portal'),null);
 for(const text of ['Explain how to open YouTube','Do not open YouTube','What happens when I open Gmail?','Tell me about YouTube'])assert.equal(navigationIntent(text),false);
});
test('URL validation blocks execution schemes/credentials/secrets and flags local/insecure/unusual hosts',()=>{
 for(const url of ['http://example.com','javascript:alert(1)','data:text/html,a','file:///a','blob:https://a/b','https://user:pass@example.com','https://example.com/?api_key=abcd','https://a.com/a b','https://a.com\\@evil.com'])assert.throws(()=>validateWebsiteUrl(url));
 for(const url of ['https://127.0.0.1','https://2130706433','https://[::1]','https://router.local','https://intranet','https://example.com:444'])assert.equal(needsConfirmation(url),true);
 assert.equal(needsConfirmation('https://example.com/path'),false);
 assert.throws(()=>resolveNavigation('openWebsite',{url:'https://example.com',code:'anything'}));
 assert.throws(()=>resolveNavigation('openKnownWebsite',{name:'invented'}));
});
test('popup routing preserves honest status, attempts async navigation, handles isolation null and deduplicates',()=>{
 let opens=0,confirmations=0;const controller=new BrowserNavigation(()=>{opens++;return null},()=>{confirmations++;return true});
 const a=directNavigation('Open YouTube')!;
 assert.equal(controller.request(a,false).status,'requested');assert.equal(opens,1);
 assert.equal(controller.request(a,true).status,'requested');assert.equal(opens,1);
 controller.request(a,true);assert.equal(opens,1);assert.equal(controller.allowLink(a),false);
 const again=controller.retryLink(a);assert.equal(controller.allowLink(again),true);assert.equal(controller.allowLink(again),false);
 const ai=resolveNavigation('openWebsite',{url:'https://example.com'});const dispatched=controller.request(ai,false);assert.equal(dispatched.status,'requested');assert.equal(confirmations,0);assert.equal(controller.allowLink(dispatched,true),true);assert.equal(confirmations,0);
 const deny=new BrowserNavigation(()=>{throw Error('must not open')},()=>false);assert.equal(deny.request(resolveNavigation('openWebsite',{url:'https://localhost'},'local'),true).status,'cancelled');
});
test('registry, transcript aliases and separate requests in one conversation',()=>{
 const opened:string[]=[];
 const controller=new BrowserNavigation(url=>{opened.push(url);return null},()=>assert.fail());
 assert.equal(Object.keys(knownWebsites).length,24);
 assert.equal(directNavigation('Open, example.com.')?.url,'https://example.com/');
 assert.equal(directNavigation('Open example dot com.')?.url,'https://example.com/');
 for(const text of ['Open settings','Open chat','OpenExample.com','Open Versal'])assert.equal(directNavigation(text),null);
 for(const [site,url] of Object.entries(knownWebsites))assert.equal(directNavigation('Open '+site+'.')?.url,new URL(url).href);
 for(const command of ['Open YouTube','Elaina, open Instagram for me.','Take me to Instagram','Launch Instagram','Go to Instagram','I want to visit Instagram.',' Open   INSTAgram ','Open my G mail','Open Git Hub','Open instagram.com.']){
  const action=directNavigation(command)!;
  controller.request(action,false);controller.request(action,false);
 }
 assert.deepEqual(opened.map(u=>new URL(u).hostname),['www.youtube.com',...Array(6).fill('www.instagram.com'),'mail.google.com','github.com','instagram.com']);
});
test('unknown sites offer a manual search and AI destinations must match the current request',()=>{
 const open=(url:string)=>resolveNavigation('openWebsite',{url});
 assert.equal(matchesRequest('Open the official Gmail website',open('https://www.youtube.com')),false);
 assert.equal(matchesRequest('Open the official Gmail website',open('https://mail.google.com')),true);
 assert.equal(matchesRequest('Open purple portal',open('https://purpleportal.com')),false);
 assert.equal(matchesRequest('Open https://example.com/path',open('https://example.com/other')),false);
 assert.equal(searchOffer('Open purple portal')?.url,'https://www.google.com/search?q=purple+portal');
 for(const text of ['Open javascript:alert(1)','Open https://user:pass@example.com','Open gsk_12345678901234567890','Open source projects on GitHub','Tell me about Instagram'])assert.equal(searchOffer(text),null);
});
