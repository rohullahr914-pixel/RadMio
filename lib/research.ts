import {z} from "zod"
import {RequestError} from "./beta-access"
export async function searchSources(query:string,news=false){
 if(!process.env.TAVILY_API_KEY)throw new RequestError("Configure TAVILY_API_KEY first.")
 const res = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + process.env.TAVILY_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query, topic:news?"news":"general", max_results: 5 }),
          signal: AbortSignal.timeout(12000),
          redirect: "error",
        });
        if (!res.ok) throw new RequestError("Search unavailable.", 502);
        const evidence = z
          .array(
            z.object({
              url: z.url().regex(/^https:\/\//),
              title: z.string(),
              content: z.string().transform((s) => s.slice(0, 900)),
            }),
          )
          .parse((await res.json()).results).slice(0,5);
        if (!evidence.length) throw new RequestError("No sources returned.");
return evidence
}
