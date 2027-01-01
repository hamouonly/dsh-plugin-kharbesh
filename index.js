import { defineTool } from "@deepseek-ai/dsh-tools";

export const name = "kharbesh-github-tools";
export const inject = ["tools"];

const OWNER = "hamouonly";
const REPO = "tahadi-t";
const REPOSITORY = `${OWNER}/${REPO}`;
const API = "https://api.github.com";
const API_VERSION = "2022-11-28";
const MAX_FILE_CHARS = 30000;

function token() {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
}

function writesEnabled() {
  return process.env.KHARBESH_ALLOW_WRITES === "true";
}

async function github(path, options = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": API_VERSION,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${API}${path}`, {
    ...options,
    headers,
  });
  const raw = await response.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = { message: raw.slice(0, 1000) };
  }
  if (!response.ok) {
    const detail = data?.message || response.statusText || "GitHub API request failed";
    throw new Error(`GitHub API ${response.status}: ${detail}`);
  }
  return data;
}

function result(value) {
  return JSON.stringify(value, null, 2);
}

function assertWriteAccess(confirmed) {
  if (!writesEnabled()) {
    throw new Error(
      "Write actions are disabled. Set KHARBESH_ALLOW_WRITES=true only after reviewing the plugin source."
    );
  }
  if (confirmed !== true) {
    throw new Error("This changes GitHub. Call again with confirm=true only after explicit human approval.");
  }
  if (!token()) {
    throw new Error("Set GITHUB_TOKEN to a GitHub token with the required repository permissions.");
  }
}

function branchName(value) {
  if (!/^[A-Za-z0-9._/-]{1,120}$/.test(value) || value.startsWith("/") || value.endsWith("/") || value.includes("..")) {
    throw new Error("Invalid branch name.");
  }
  return value;
}

export function apply(ctx) {
  ctx.tools.register(defineTool({
    name: "kharbesh_repo_info",
    description: "Read metadata for the fixed Kharbesh repository hamouonly/tahadi-t.",
    parameters: {},
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute() {
      const repo = await github(`/repos/${REPOSITORY}`);
      return result({
        full_name: repo.full_name,
        description: repo.description,
        default_branch: repo.default_branch,
        visibility: repo.visibility,
        archived: repo.archived,
        html_url: repo.html_url,
        permissions: repo.permissions,
      });
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_list_files",
    description: "List tracked file paths in Kharbesh. Optionally filter by a directory prefix and branch/ref.",
    parameters: {
      directory: { type: "string", required: true, description: "Directory prefix, for example src/lib. Use an empty string for all directories." },
      ref: { type: "string", required: true, description: "Branch, tag, or commit. Use an empty string for the repository default branch." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const repo = await github(`/repos/${REPOSITORY}`);
      const ref = args.ref || repo.default_branch;
      const tree = await github(`/repos/${REPOSITORY}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
      const prefix = args.directory ? args.directory.replace(/^\/+|\/+$/g, "") + "/" : "";
      const files = (tree.tree || [])
        .filter(item => item.type === "blob" && (!prefix || item.path.startsWith(prefix)))
        .slice(0, 500)
        .map(item => ({ path: item.path, size: item.size, sha: item.sha }));
      return result({ ref, truncated: Boolean(tree.truncated), count: files.length, files });
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_read_file",
    description: "Read a text file from hamouonly/tahadi-t. Output is capped to prevent oversized responses.",
    parameters: {
      path: { type: "string", required: true, description: "Repository-relative file path." },
      ref: { type: "string", required: true, description: "Branch, tag, or commit; defaults to the default branch." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const path = args.path.replace(/^\/+/, "");
      if (!path || path.split("/").includes("..")) throw new Error("Invalid repository file path.");
      const suffix = args.ref ? `?ref=${encodeURIComponent(args.ref)}` : "";
      const file = await github(`/repos/${REPOSITORY}/contents/${path.split("/").map(encodeURIComponent).join("/")}${suffix}`);
      if (Array.isArray(file) || file.type !== "file" || !file.content) {
        throw new Error("The requested path is not a readable file.");
      }
      const decoded = Buffer.from(file.content, "base64").toString("utf8");
      return decoded.length > MAX_FILE_CHARS
        ? decoded.slice(0, MAX_FILE_CHARS) + "\n\n[Truncated at 30,000 characters]"
        : decoded;
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_search_code",
    description: "Search code in the fixed Kharbesh repository using GitHub code search.",
    parameters: {
      query: { type: "string", required: true, description: "Search terms or code fragment." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const q = `${args.query} repo:${REPOSITORY}`;
      const found = await github(`/search/code?q=${encodeURIComponent(q)}&per_page=20`);
      return result({
        total_count: found.total_count,
        items: (found.items || []).map(item => ({
          path: item.path,
          html_url: item.html_url,
          repository: item.repository?.full_name,
        })),
      });
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_list_pull_requests",
    description: "List pull requests in hamouonly/tahadi-t.",
    parameters: {
      state: { type: "string", required: true, description: "open, closed, or all. Use an empty string for open." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const state = ["open", "closed", "all"].includes(args.state) ? args.state : "open";
      const prs = await github(`/repos/${REPOSITORY}/pulls?state=${state}&per_page=30`);
      return result(prs.map(pr => ({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        draft: pr.draft,
        head: pr.head.ref,
        base: pr.base.ref,
        html_url: pr.html_url,
      })));
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_create_branch",
    description: "Create a branch in hamouonly/tahadi-t. Requires writes enabled and confirm=true.",
    parameters: {
      branch: { type: "string", required: true, description: "New branch name." },
      from: { type: "string", required: true, description: "Existing branch or commit. Use an empty string for the default branch." },
      confirm: { type: "boolean", required: true, description: "Must be true only after explicit human approval." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      assertWriteAccess(args.confirm);
      const repo = await github(`/repos/${REPOSITORY}`);
      const base = args.from || repo.default_branch;
      const ref = await github(`/repos/${REPOSITORY}/git/ref/heads/${encodeURIComponent(base)}`);
      const created = await github(`/repos/${REPOSITORY}/git/refs`, {
        method: "POST",
        body: JSON.stringify({ ref: `refs/heads/${branchName(args.branch)}`, sha: ref.object.sha }),
      });
      return result({ ref: created.ref, sha: created.object.sha, html_url: `https://github.com/${REPOSITORY}/tree/${encodeURIComponent(args.branch)}` });
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_put_file",
    description: "Create or update a text file in hamouonly/tahadi-t, committing it to a branch. Requires writes enabled and confirm=true.",
    parameters: {
      path: { type: "string", required: true, description: "Repository-relative file path." },
      content: { type: "string", required: true, description: "Complete new UTF-8 file content." },
      message: { type: "string", required: true, description: "Git commit message." },
      branch: { type: "string", required: true, description: "Existing target branch." },
      confirm: { type: "boolean", required: true, description: "Must be true only after explicit human approval." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      assertWriteAccess(args.confirm);
      const repo = await github(`/repos/${REPOSITORY}`);
      if (args.branch === repo.default_branch) {
        throw new Error(`Direct commits to the default branch (${repo.default_branch}) are blocked. Create a feature branch and open a pull request.`);
      }
      if (!args.path || args.path.split("/").includes("..")) throw new Error("Invalid repository file path.");
      const encodedPath = args.path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
      let sha;
      try {
        const existing = await github(`/repos/${REPOSITORY}/contents/${encodedPath}?ref=${encodeURIComponent(args.branch)}`);
        if (existing.type === "file") sha = existing.sha;
      } catch (error) {
        if (!String(error.message).includes("GitHub API 404")) throw error;
      }
      const saved = await github(`/repos/${REPOSITORY}/contents/${encodedPath}`, {
        method: "PUT",
        body: JSON.stringify({
          message: args.message,
          content: Buffer.from(args.content, "utf8").toString("base64"),
          branch: args.branch,
          ...(sha ? { sha } : {}),
        }),
      });
      return result({ path: saved.content?.path, commit: saved.commit?.sha, html_url: saved.content?.html_url });
    },
  }));

  ctx.tools.register(defineTool({
    name: "kharbesh_create_pull_request",
    description: "Open a pull request in hamouonly/tahadi-t. Requires writes enabled and confirm=true.",
    parameters: {
      title: { type: "string", required: true, description: "Pull request title." },
      body: { type: "string", required: true, description: "Pull request description. Use an empty string to omit." },
      head: { type: "string", required: true, description: "Source branch containing the changes." },
      base: { type: "string", required: true, description: "Target branch. Use an empty string for the repository default branch." },
      confirm: { type: "boolean", required: true, description: "Must be true only after explicit human approval." },
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      assertWriteAccess(args.confirm);
      const repo = await github(`/repos/${REPOSITORY}`);
      const pr = await github(`/repos/${REPOSITORY}/pulls`, {
        method: "POST",
        body: JSON.stringify({
          title: args.title,
          body: args.body || "",
          head: args.head,
          base: args.base || repo.default_branch,
        }),
      });
      return result({ number: pr.number, html_url: pr.html_url, state: pr.state });
    },
  }));
}
