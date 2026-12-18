'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button, Select, TextInput } from '@silver-medical/ui/controls';
import { clearOrderAccess, commerce } from './client';
import { LivePage, Notice, SessionNotice, useAction } from './common';
import { OrderHistory } from './orders';
import { useLiveShop } from './session';
import type { Customer, DeliveryAddress } from './types';

const titles:Record<string,string>={login:'Sign in',register:'Create an account',forgot:'Request a reset code',reset:'Reset password',verify:'Verify email'};
const authLinks:Record<string,string[]> = {login:['register','forgot','verify'],register:['login'],forgot:['reset','login'],reset:['forgot','login'],verify:['login']};
const views=['profile','orders','addresses','professional'] as const;
const viewNames:Record<typeof views[number],string>={profile:'Profile',orders:'Order history',addresses:'Address book',professional:'Professional access'};

export function LiveAccount({view,returnToCheckout,token=''}:{view:string;returnToCheckout:boolean;token?:string}) {
  const shop=useLiveShop()!, action=useAction();
  const [mode,setMode]=useState(Object.hasOwn(titles,view)?view:'login'),[code,setCode]=useState(token),[note,setNote]=useState('');
  const [section,setSection]=useState<typeof views[number]>(views.find(v=>v===view)??'profile');
  const [externalCode,setExternalCode]=useState(Boolean(token) || view==='reset' || view==='verify');
  function select(next:string) {setMode(next);setCode('');setNote('');setExternalCode(next==='reset'||next==='verify');}
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); const fields=Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async()=>{
      const response=await commerce<{devToken?:string}>('/account/'+mode,'POST',fields);
      setCode(mode==='register' ? response.devToken??'' : '');
      if(mode==='reset') clearOrderAccess();
      if(mode==='register') {setMode('verify');setExternalCode(true);setNote('Enter the verification code for your new account.');}
      if(mode==='forgot') {setMode('reset');setExternalCode(true);setNote('If an account matches that email, a reset message has been queued. Enter the code from that message.');}
      if(mode==='verify'||mode==='reset'||mode==='login') {setMode('login');setExternalCode(false);
        setNote(mode==='verify'?'Email verified.':mode==='reset'?'Password updated. Sign in with your new password.':'');}
      await shop.refresh();
    });
  }
  const showForm=!shop.user || externalCode;
  const auth=<form key={mode} className="order-panel live-stack" onSubmit={submit}><h2>{titles[mode]}</h2>
    {mode==='register' && <TextInput label="Full name" name="name" autoComplete="name" required maxLength={100}/>}
    {['register','login','forgot'].includes(mode) && <TextInput label="Email" name="email" type="email" autoComplete="email" required/>}
    {['verify','reset'].includes(mode) && <>{code && <p className="live-token">Code supplied for this session <strong>{code}</strong></p>}
      <TextInput label={mode==='verify'?'Verification code':'Password reset code'} key={code} name="token" autoComplete="one-time-code" defaultValue={code} required/></>}
    {['register','reset','login'].includes(mode) && <TextInput label={mode==='reset'?'New password':'Password'} name="password" type="password"
      autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='login'?1:10} maxLength={128} required hint={mode==='login'?undefined:'Use 10 to 128 characters.'}/>}
    <Notice text={action.error}/><Button type="submit" loading={action.busy}>{titles[mode]}</Button>
    {mode==='verify' && shop.user && !shop.user.verified && <Button variant="secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
      await commerce('/account/verification-code','POST');setCode('');setNote('A new verification code has been queued for your email address.');
    })}>Send a new verification code</Button>}
    <div className="live-links">{authLinks[mode].map(v=>
      <Button key={v} size="sm" variant="ghost" disabled={action.busy} onClick={()=>select(v)}>{titles[v]}</Button>)}
      {shop.user && <Button variant="secondary" onClick={()=>{setExternalCode(false);setNote('');}}>Back to account</Button>}</div>
  </form>;
  return <LivePage title="Your account">{!shop.ready ? <SessionNotice error={shop.sessionError} retry={shop.refresh}/> :
    <div className="live-stack">{note && <p role="status">{note}</p>}{showForm ? auth : shop.user && <>
      <div className="order-panel live-stack"><div className="live-row"><div><h2>{shop.user.name}</h2><p>{shop.user.email}</p></div>
        <Button variant="secondary" loading={action.busy} onClick={()=>void action.run(async()=>{await commerce('/account/logout','POST');clearOrderAccess();await shop.refresh();select('login');})}>Sign out</Button></div>
        <nav className="live-links" aria-label="Account sections">{views.map(v=><Button key={v} size="sm" variant={v===section?'primary':'ghost'} onClick={()=>setSection(v)}>{viewNames[v]}</Button>)}</nav>
        {returnToCheckout && <Link href="/checkout">Continue to checkout</Link>}<Notice text={action.error}/></div>
      {section==='orders'?<OrderHistory userId={shop.user.id}/> : section==='addresses'?<Addresses user={shop.user}/> :
        section==='professional'?<Professional user={shop.user} verify={()=>select('verify')}/> :
        <section className="order-panel live-stack"><h2>Profile</h2><p>Email {shop.user.verified?'verified':'awaiting verification'}</p>
          {!shop.user.verified && <Button onClick={()=>select('verify')}>Verify email</Button>}
          <div className="live-links"><Button variant="secondary" onClick={()=>{setExternalCode(true);setMode('forgot');setCode('');}}>Reset password</Button>
          <Link href="/saved">Saved products</Link></div></section>}
    </>}</div>}</LivePage>;
}

function Addresses({user}:{user:Customer}) {
  const shop=useLiveShop()!,action=useAction();
  const [editing,setEditing]=useState(-1);
  const address=user.addresses[editing], [version,setVersion]=useState(0);
  const territories = shop.markets.map(market=>({value:market.territory,label:market.name}));
  if (address && !territories.some(option=>option.value===address.territory)) {
    territories.push({value:address.territory,label:address.territory});
  }
  async function save(addresses:DeliveryAddress[]) {
    await commerce('/account/addresses','PUT',{addresses});await shop.refresh();setEditing(-1);setVersion(v=>v+1);
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const field=(key:string)=>String(form.get(key)??'');
    const value={name:field('name'),address:field('address'),postcode:field('postcode'),territory:field('territory')};
    void action.run(()=>save(editing<0?[...user.addresses,value]:user.addresses.map((a,i)=>i===editing?value:a)));
  }
  return <section className="order-panel live-stack"><h2>Address book</h2>
    {user.addresses.map((a,i)=><div className="live-row" key={i}><div><strong>{a.name}</strong><p>{a.address}, {a.postcode} · {a.territory}</p></div>
      <div className="live-links"><Button variant="secondary" size="sm" onClick={()=>setEditing(i)}>Edit</Button>
        <Button variant="ghost" size="sm" disabled={action.busy} onClick={()=>void action.run(()=>save(user.addresses.filter((_,j)=>j!==i)))}>Remove</Button></div></div>)}
    {(user.addresses.length<10 || editing>=0) && <form className="live-stack" key={editing+':'+version} onSubmit={submit}>
      <h3>{editing<0?'Add an address':'Edit address'}</h3><TextInput name="name" label="Recipient name" defaultValue={address?.name??user.name} required/>
      <TextInput name="address" label="Street address" defaultValue={address?.address} maxLength={350} required/>
      <div className="live-form-row"><TextInput name="postcode" label="Postal code" defaultValue={address?.postcode} maxLength={24} required/>
      <Select name="territory" label="Territory" defaultValue={address?.territory??shop.territory} options={territories}/></div>
      <div className="live-links"><Button type="submit" loading={action.busy} disabled={!territories.length}>Save address</Button>{editing>=0 && <Button variant="ghost" onClick={()=>setEditing(-1)}>Cancel</Button>}</div>
    </form>}<Notice text={action.error}/></section>;
}

function Professional({user,verify}:{user:Customer;verify:()=>void}) {
  const action=useAction(),shop=useLiveShop()!;
  function apply(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();const fields=Object.fromEntries(new FormData(event.currentTarget));
    void action.run(async()=>{await commerce('/account/professional','POST',fields);await shop.refresh();});
  }
  return <section className="order-panel live-stack"><h2>Professional access</h2>
    <p>Application status · {user.professionalStatus==='none'?'No application':user.professionalStatus}</p>
    {!user.verified?<Button onClick={verify}>Verify email to apply</Button> :
      !['approved','pending'].includes(user.professionalStatus) && <form className="live-stack" onSubmit={apply}>
        <TextInput name="organisation" label="Organisation" required maxLength={160}/>
        <TextInput name="registration" label="Professional registration or practice reference" maxLength={220} required/>
        <Button type="submit" loading={action.busy}>Submit application</Button></form>}
    <Notice text={action.error}/></section>;
}
