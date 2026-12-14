import {ALLOWED_ORIGIN} from './config.js';
import {createHandler} from './core.js';
const handle=createHandler(chrome,ALLOWED_ORIGIN);
chrome.runtime.onMessageExternal.addListener((message,sender,sendResponse)=>{
 handle(message,sender).then(sendResponse);
 return true;
});
