import { showToast,type ToastHandle } from '@hubble/module-sdk/controls';
import type { Drafts } from './draft-store.js';

/** What the page says once and lets go: a failure, or that something was done. */
export type Report=(message:string,kind?:'error'|'info',title?:string)=>void;
const shown=new Set<Promise<ToastHandle>>();
/**
 * Says it in Hubble's toast, which stacks with the Undo toast instead of lying under it. A short message is the
 * toast's title; a longer one goes under `title`, or under the page's name. An empty message takes back what this
 * page still has showing, as when the operator starts the action again. What stays wrong afterwards is said where
 * it is: on the cell, in the lane's strip, in the footer and in Not sent.
 */
export const report:Report=(message,kind='error',title)=>{
  if(!message){for(const toast of shown)void toast.then(handle=>handle.dismiss(),()=>{});shown.clear();return;}
  const heading=title??(message.length<=64?message:'Camera Control');
  const toast=showToast({kind:kind==='error'?'failure':'success',title:heading,...(heading===message?{}:{message})});
  shown.add(toast);setTimeout(()=>shown.delete(toast),10_000);
  // Hubble's toast is required, so this is only a page that lost its host: the footer still says it.
  toast.catch(()=>{const line=document.getElementById('save-status');if(line){line.textContent=message;setTone(line,kind==='error'?'failure':'');}});
};
/**
 * A change this copy or the workspace turned down because another window made one first: the one refusal a toast still
 * tells, since what the operator sees changed under them. Every such reason speaks of another editor, or of what
 * happened before the change saved.
 */
export const changedElsewhere=(reason:string)=>/ in another editor| before /.test(reason);
/** That reason in the operator's words: the other editor is another window. */
export const elsewhereWords=(reason:string)=>reason.replace(' Your draft is retained.','').replace('another editor','another window');
/**
 * Does it, then offers Undo in Hubble's toast: that one step, wherever it is in the history by then.
 * Returns whether the change was taken.
 */
export function submitWithUndo<D,M extends {kind:string}>(store:Drafts<D,M>,operation:M,title:string):boolean{
  const before=store.undo.at(-1);
  if(!store.submit(operation))return false;
  const step=store.undo.at(-1);if(!step||step===before)return true;
  void showToast({title,undo:()=>{
    if(store.undo.at(-1)===step){store.history(false);return;}
    // Something else was done since: put this one back as a step of its own.
    const at=store.undo.lastIndexOf(step);if(at<0)return;
    store.undo.splice(at,1);store.submit(step);
  }}).catch(()=>{});
  return true;
}

/** A tone Hubble draws: on a status, a footer line, a note or a tag. No tone is the quiet one. */
export const setTone=(node:HTMLElement,tone:string)=>{if(tone){if(node.dataset.tone!==tone)node.dataset.tone=tone;}else if(node.dataset.tone!==undefined)delete node.dataset.tone;};
/** What a control does, or why it cannot be pressed now, in Hubble's tooltip. */
export const setTip=(node:HTMLElement,tip:string)=>{if(tip){if(node.dataset.hubbleTip!==tip)node.dataset.hubbleTip=tip;}else if(node.dataset.hubbleTip!==undefined)delete node.dataset.hubbleTip;};
/** The number Hubble draws after a button's or a tab's words. None is no number. */
export const setCount=(node:HTMLElement,count:number)=>{if(count){if(node.dataset.hubbleCount!==String(count))node.dataset.hubbleCount=String(count);}else if(node.dataset.hubbleCount!==undefined)delete node.dataset.hubbleCount;};
/**
 * The pressed button while its work runs: it keeps its words, its look and its width, and Hubble draws its spinner and
 * the verb the button was given (data-busy-verb). The button is off for as long, so it cannot be pressed twice.
 */
export function setBusy(button:HTMLElement,on:boolean){
  if(on===(button.getAttribute('aria-busy')==='true'))return;
  if(on)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
}
