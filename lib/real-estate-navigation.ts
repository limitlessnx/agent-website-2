import type { AdminNavGroup } from "@/components/admin/navigationConfig";
import { realEstateWorkspacePaths } from "./real-estate-workspace";
export type RealEstateNavigationCapabilities = { customers: boolean; conversations: boolean; systems: boolean; appointments: boolean; analytics: boolean; billing: boolean; team: boolean; support: boolean };
/** Presentation only. Every destination retains its server authorization. */
export function realEstateTenantNavigation(capabilities: RealEstateNavigationCapabilities): AdminNavGroup[] {
 const p=realEstateWorkspacePaths("portal");
 const item=(href:string,label:string)=>({href,label,exact:href===p.home});
 const group=(id:string,label:string,items:Array<{href:string;label:string}>)=>({id,label,sections:[{items}]});
 return [
  group("overview","Overview",[item(p.home,"Workspace Overview"),item("/portal/notifications","Needs Attention")]),
  group("real-estate","Real Estate",capabilities.customers?[item(p.leads,"Leads & CRM"),item(p.propertyEditor,"Property Catalog"),item(p.estates,"Estate Catalog"),item(p.media,"Property Media"),item(p.inspections,"Inspections"),item(p.operations,"Real Estate Operations"),item(p.followups,"Follow-up Control")]:[]),
  group("systems","AI Agents & Automations",capabilities.systems?[item("/portal/workflows","Systems & Workflows"),item("/portal/agents","Agents"),item(p.maia,"Maia"),item(p.leo,"Leo Activity & Approvals")]:[]),
  group("communications","Communications & Integrations",[...(capabilities.conversations?[item(p.conversations,"Conversations")]:[]),...(capabilities.customers&&capabilities.conversations?[item(p.campaigns,"Campaigns")]:[]),item("/portal/integrations","Integrations"),item(p.social,"Flux Social")]),
  group("operations","Operations & Monitoring",[item(p.activity,"Activity"),...(capabilities.analytics?[item(p.analytics,"Analytics")]:[]),...(capabilities.support?[item("/portal/support","Support & Leo")]:[])]),
  group("billing","Billing & Usage",capabilities.billing?[item(p.payments,"Payments & Installments"),item("/portal/billing","Billing & Credits")]:[]),
  group("security","Security & Settings",[...(capabilities.team?[item("/portal/team","Team")]:[]),item("/portal/settings","Settings")]),
 ].filter(g=>g.sections[0].items.length);
}
