import Page from "@/components/real-estate/InstallmentsPage";
export const dynamic="force-dynamic";
export default function InstallmentsPage({searchParams}:{searchParams?:Promise<{attention?:string;page?:string;success?:string}>}){return <Page surface="portal" searchParams={searchParams}/>;}
