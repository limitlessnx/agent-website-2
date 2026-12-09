import Page from "@/components/real-estate/FollowupsPage";
export const dynamic="force-dynamic";
export default function FollowupsPage({searchParams}:{searchParams?:Promise<{attention?:string;page?:string;success?:string}>}){return <Page surface="portal" searchParams={searchParams}/>;}
