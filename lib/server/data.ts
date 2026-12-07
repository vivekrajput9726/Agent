import "server-only";
import { getRepositories } from "@/database";

export function repos() {
  return getRepositories();
}
