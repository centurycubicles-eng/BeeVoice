"use client";
import { useActionState } from "react";
import { createBrand } from "@/app/actions";
export function AddCustomer() {
  const [r, act, busy] = useActionState(createBrand, null);
  return <form action={act} className="mt-12 max-w-xl"><h2 className="mb-4 text-[26px]">Add a customer</h2><label className="lab" htmlFor="name">Business name</label><div className="flex gap-2"><input id="name" name="name" className="field" maxLength={60} required /><button className="btn btn-main" disabled={busy}>Add customer</button></div>{r && !r.ok && <p role="alert" className="mt-2 font-semibold text-bad">{r.message}</p>}</form>;
}
