import {ALLOWED_ORIGIN} from './config.js';
const enabled=document.getElementById('enabled'),status=document.getElementById('status');
document.getElementById('origin').textContent=ALLOWED_ORIGIN;
document.getElementById('extension-id').value=chrome.runtime.id;
enabled.disabled=true;
try {enabled.checked=(await chrome.storage.local.get('enabled')).enabled===true;enabled.disabled=false;status.textContent=enabled.checked?'Authorized for this exact site.':'Automatic opening is off.';}
catch {status.textContent='Settings could not be loaded. Reopen the extension.';}
enabled.addEventListener('change',async()=>{
 enabled.disabled=true;
 try {await chrome.storage.local.set({enabled:enabled.checked});status.textContent=enabled.checked?'Authorized for this exact site.':'Automatic opening is off.';}
 catch {enabled.checked=false;status.textContent='Could not save. Reopen the extension and check its setting.';}
 finally {enabled.disabled=false;}
});
