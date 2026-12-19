# Compatibility

DevForge is a GitHub Action that inspects repository files, Git changes, GitHub Actions workflows and available CI logs. It does not compile, run or certify the application being analysed.

## Representative language coverage

| Ecosystem | ChangeRadar coverage | Representative validation |
|---|---|---|
| JavaScript / TypeScript | Static relative imports and test relationships | Passed |
| Python | Static imports and test relationships | Passed, including an AI-agent-style Python package |
| Go | Local package imports, including grouped imports; `_test.go` naming | Passed |
| Java / Kotlin | Package imports and common test naming | Passed |
| C# / .NET | Namespace-to-file convention and common test naming | .NET build passed |
| Rust | `mod` declarations and static `crate` / `self` / `super` module paths | Cargo tests passed |
| C / C++ | Quoted local header includes | C++ compile-and-run fixture passed |
| Ruby | `require_relative` | Passed |
| PHP | Relative `require` / `include` paths using `__DIR__` | Passed |

These checks use small representative projects and common source-layout conventions. ChangeRadar only uses same-language test-name matching when it cannot find an import path; direct static import links can cross module boundaries. These are not full compiler, language-server or framework analyses.

## Other tools

- **FailureVault:** analyses available GitHub Actions failure logs. Common runtime error forms from Python, Java, Go, Rust, C/C++, .NET, Ruby and PHP are covered by regression tests. Its usefulness still depends on log access and recognisable error messages.
- **CleanRoom:** recognises common setup instructions and checks common project manifests for JavaScript, Python, Go, Rust, Java, .NET, Ruby, PHP and CMake command patterns. It does not reconcile every ecosystem's imports against dependency manifests.
- **WorkflowWaste:** analyses GitHub Actions YAML using predefined rules. It does not inspect the internals of every reusable workflow or composite action.
- **ConfigGraph:** maps names from environment files, JSON/YAML, TOML configuration files, XML configuration files, properties, INI and Compose files. TOML/XML values are not returned. Build metadata such as `Cargo.toml` and `pyproject.toml` is not treated as application configuration.

## Important limitations

- ChangeRadar is static and convention-based. It may miss dynamic imports, path aliases, reflection, generated code, C/C++ macro effects, linker relationships, framework-specific dependency injection, and network/database effects.
- Unity and Unreal project semantics and full engine builds have not been verified. C# or C++ source files and GitHub Actions workflows may still be inspected where their patterns match.
- AI-agent frameworks and external model providers have not been individually integrated or tested. The Python fixture validates ordinary Python module relationships, not model quality or agent behaviour.
- Windows, macOS and self-hosted runners remain unverified; the representative workflows use GitHub-hosted Ubuntu runners.
- A successful DevForge run means the analysis completed. It does not mean the target application builds, passes its own tests, or is secure.
