// Bunny's tag chooser; no credential input or storage.
export const TAG=/^[0-9a-z]{26}$/;
export function bookmarkPath(value){
  const tag=value.trim().toLowerCase();
  return TAG.test(tag)?"/"+tag:null;
}
if(typeof document!=="undefined"&&location.pathname==="/"&&!TAG.test(location.hash.slice(1).split("&")[0])){
  const form=document.getElementById("bunny-tag-form");
  const input=document.getElementById("bunny-pc-tag");
  const error=document.getElementById("bunny-tag-error");
  form.hidden=false;
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const path=bookmarkPath(input.value);
    if(!path){error.textContent="Use the 26-character viewer tag, not the six-digit code.";return;}
    location.assign(path);
  });
}
