"use client";
import { Printer } from "lucide-react";
export const Print = () => <button className="btn" onClick={() => window.print()}><Printer size={17} />Print or save as PDF</button>;
