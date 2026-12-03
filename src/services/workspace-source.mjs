import { execFileSync } from 'node:child_process';
import path from 'node:path';

export async function readWorkspaceSource({ adminDir, git, gitChanges }) {
    // 注意（本轮修正）：LilyMap 是博客仓库的子模块，`createGitService({ repoRoot })`
    // 把工作目录设在**博客根目录**，因此 git() 与 gitChanges() 拿到的是博客的 HEAD。
    // 早期实现把这份数据标成 scope='lilymap-admin'，等于用博客 SHA 冒充管理端来源
    // （实测 admin 实际 HEAD 是 10ac5a4，而接口报的是博客的 d30d0a9）。
    //
    // 现在分开取：
    //   admin  → admin 目录自身的 git（它是独立工作树根）
    //   blog   → repoRoot 的 git（用于说明"被管理的博客"状态，标签写清楚）
    // 两个来源都各带 scope，谁都不会被冒充。
    const runGitIn = async (cwd, args) => {
      try {
        const out = execFileSync('git', ['-C', cwd, ...args], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        }).trim();
        return { ok: true, value: out };
      } catch {
        return { ok: false, value: '' };
      }
    };

    const adminRootDir = adminDir;
    const adminTop = await runGitIn(adminRootDir, ['rev-parse', '--show-toplevel']);
    // 只有 admin 自身是工作树根时才用它，否则视为"无独立 Git 信息"，
    // 避免 git 向上递归取到父仓库（博客）的 HEAD。
    const adminIsOwnTree = adminTop.ok
      && path.resolve(adminTop.value).replace(/\\/g, '/').toLowerCase()
         === path.resolve(adminRootDir).replace(/\\/g, '/').toLowerCase();

    const [adminHead, adminBranch, adminStatus, blogHead, blogBranch, blogChanges] = await Promise.all([
      adminIsOwnTree ? runGitIn(adminRootDir, ['rev-parse', 'HEAD']) : Promise.resolve({ ok: false, value: '' }),
      adminIsOwnTree ? runGitIn(adminRootDir, ['rev-parse', '--abbrev-ref', 'HEAD']) : Promise.resolve({ ok: false, value: '' }),
      adminIsOwnTree ? runGitIn(adminRootDir, ['status', '--porcelain']) : Promise.resolve({ ok: false, value: '' }),
      git(['rev-parse', 'HEAD']),
      git(['rev-parse', '--abbrev-ref', 'HEAD']),
      gitChanges(),
    ]);

    return {
      // 管理端源码（本进程实际运行的代码）
      head: adminHead.ok ? adminHead.value : '',
      branch: adminBranch.ok ? adminBranch.value : '',
      dirty: adminStatus.ok ? adminStatus.value.length > 0 : undefined,
      scope: 'lilymap-admin',
      // 被管理的博客仓库状态，显式区分，供 UI 分别展示
      managedBlog: {
        scope: 'blog',
        head: blogHead.code === 0 ? blogHead.stdout.trim() : '',
        branch: blogBranch.code === 0 ? blogBranch.stdout.trim() : '',
        dirty: Array.isArray(blogChanges) ? blogChanges.length > 0 : undefined,
      },
    };
}
