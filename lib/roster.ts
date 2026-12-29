export const agents = ['manager','sales','support','operations','receptionist','marketing'] as const;
export type Agent = (typeof agents)[number];
export const roles: Record<Agent,{name:string;scope:string;starter:string}> = {
 manager:{name:'Manager',scope:'Plan work, select specialists and review their handoffs.',starter:'Prioritize my open tasks and suggest the next step.'},
 sales:{name:'Sales',scope:'Identify opportunities and prepare personal follow-ups.',starter:'Which leads should I follow up with first?'},
 support:{name:'Communications',scope:'Answer customer questions with cited company knowledge.',starter:'How does onboarding work?'},
 operations:{name:'Operations',scope:'Review the queue and turn a brief into practical next steps.',starter:'Summarize our operational workload.'},
 receptionist:{name:'Research & Growth',scope:'Research opportunities from supplied documents and distinguish recommendations from evidence. Never invent links or publication dates.',starter:'Suggest growth opportunities from our knowledge base.'},
 marketing:{name:'Marketing',scope:'Plan campaigns and draft content grounded in company facts.',starter:'Draft an onboarding email for new customers.'},
};
export type Profile={agent:Agent;voiceId:string;avatar:string};
export const triggers=['hourly','daily','weekly','inquiry','taskDone'] as const;
export const recipes=['briefing','followUp','task','campaign','inventory','spoken','news'] as const;
export const triggerNames={hourly:'Hourly',daily:'Daily',weekly:'Weekly',inquiry:'After inquiry processing',taskDone:'When a task is completed'};
export const recipeNames={briefing:'Workspace report',followUp:'Prepare a lead follow-up',task:'Create an internal task',campaign:'Draft campaign content',inventory:'Low inventory (5 or fewer)',news:'News watch via Tavily (public topics only)',spoken:'Narrated operational report (live)'};
