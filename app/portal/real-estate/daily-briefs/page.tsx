import Page from "@/components/real-estate/DailyBriefsPage";
export const dynamic="force-dynamic";
export default function BriefsPage({searchParams}:{searchParams?:Promise<{date?:string}>}){return <Page surface="portal" searchParams={searchParams}/>;}
