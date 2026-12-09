import Page from "@/components/real-estate/InspectionsPage";
export const dynamic="force-dynamic";
export default function WorkspacePage({searchParams}:{searchParams?:Promise<{attention?:string;page?:string;inspection?:string;success?:string}>}){return <Page surface="portal" searchParams={searchParams}/>;}
