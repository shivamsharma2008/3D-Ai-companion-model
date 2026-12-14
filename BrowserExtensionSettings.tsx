import {useEffect,useState} from 'react';
import {BrowserExtension} from '../services/BrowserExtension';

export function BrowserExtensionSettings({bridge}:{bridge:BrowserExtension}) {
 const [state,setState]=useState(bridge.snapshot),[id,setId]=useState(state.id);
 useEffect(()=>bridge.subscribe(setState),[bridge]);
 return <section aria-label="Browser extension">
  <h3>Browser extension</h3>
  <p className="fine-print" role="status">{state.status}</p>
  <label className="settings-field">Extension ID<input aria-label="Extension ID" value={id} maxLength={32} autoComplete="off" spellCheck={false} placeholder="Copy the ID from the extension popup" onChange={e=>{setId(e.target.value);bridge.configure(e.target.value);}}/></label>
  <div className="button-row">
   <button type="button" className="secondary-button" disabled={state.checking} onClick={()=>void bridge.connect()}>Connect Extension</button>
   <button type="button" className="secondary-button" disabled={state.checking} onClick={()=>void bridge.connect()}>Test Connection</button>
   <button type="button" className="secondary-button" onClick={()=>bridge.disconnect()}>Disconnect Extension</button>
  </div>
  <label className="toggle-row"><span>Enable Automatic Website Opening<small>Open ordinary sites you explicitly request by voice or text. Enable the extension's own switch first. This preference is saved on this browser.</small></span><input type="checkbox" checked={state.enabled} disabled={!state.authorized&&!state.enabled} onChange={e=>bridge.enable(e.target.checked)}/></label>
  <details><summary>Installation and connection instructions</summary>
   <p className="fine-print">Extract the Elaina Browser Companion ZIP. In Chrome or Edge, open Extensions, enable Developer mode, select Load unpacked and choose the extracted folder containing manifest.json. Nothing is installed automatically.</p>
   <p className="fine-print">Open the extension popup, check its allowed site, enable automatic opening, and copy its ID here. Click Connect Extension, then enable this site's switch. Use the separate local-demo package only with http://localhost:5176. The production package only accepts https://elaina-ai-companion.vercel.app.</p>
   <p className="fine-print">Disconnect turns off this site's requests. To revoke the extension's authorization, turn off its popup switch or disable/remove it. Without the extension, typed commands use browser-supported tabs and voice commands offer a link. A timeout is never retried automatically because a tab may already exist.</p>
  </details>
 </section>;
}
