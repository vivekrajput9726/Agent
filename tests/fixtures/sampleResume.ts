import type { ResumeContent } from "@/types/resume";

/** Fictional candidate used only in tests. */
export const SAMPLE_RESUME: ResumeContent = {
  name: "Test Candidate",
  headline: "Frontend Developer",
  contact: { email: "test@example.com", phone: "+91 90000 00000", location: "Pune, India", links: ["https://github.com/example"] },
  summary: "Frontend developer with 3 years of experience building React and TypeScript applications.",
  skills: [
    { category: "Frontend", items: ["React.js", "TypeScript", "Next.js", "Tailwind CSS"] },
    { category: "Tooling", items: ["Vite", "Jest", "Git"] },
  ],
  experience: [
    {
      company: "Example Labs", title: "Software Developer", location: "Pune", startDate: "Jan 2023", endDate: "Present",
      bullets: [
        "Built dashboard features in React.js and TypeScript for workflow management.",
        "Migrated the build from CRA to Vite, cutting build time by 40%.",
      ],
    },
  ],
  projects: [{ name: "Shop App", description: "Online store with cart and checkout.", bullets: [], technologies: ["React", "Node.js"] }],
  education: [{ institution: "Example University", degree: "MCA", field: null, startDate: "2020", endDate: "2022", grade: null }],
  certifications: [],
  otherSections: [],
};
