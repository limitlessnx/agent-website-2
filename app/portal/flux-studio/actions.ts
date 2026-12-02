"use server";
import { redirect } from "next/navigation";
export async function importStudioWeek(_form:FormData){redirect("/portal");}
export async function requestStudioState(_form:FormData){redirect("/portal");}
