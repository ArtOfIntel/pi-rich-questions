# Documentation TODOs

Future documentation should cover:

- **Getting started**
  - Supported Pi versions and runtime prerequisites
  - Local, Git, and npm installation workflows
  - Enabling, disabling, updating, and removing the package
  - Reloading Pi after extension changes

- **Question authoring guide**
  - Choosing between radio, checkbox, and text questions
  - Keeping navigation labels short while preserving full context
  - Writing useful prompts, recommendations, caveats, and option tradeoffs
  - Stable option values, defaults, required questions, and custom answers
  - Presenter notes versus user response notes
  - Good and bad schema examples

- **Interaction and accessibility**
  - Complete keyboard reference
  - Multiline editing behavior across terminal protocols
  - Vertical scrolling and small-terminal behavior
  - Unicode, ANSI, IME, and hardware-cursor considerations
  - Cancellation and recovery behavior

- **Result contract**
  - Model-facing text format
  - Structured `details` format
  - How all presented options and selected answers are represented
  - Stable values, option indexes, custom values, and notes
  - Backward-compatibility expectations between releases

- **`/answer-rich` extraction**
  - Fixed model and provider preference order
  - Authentication and provider environment handling
  - Extraction prompt and structural validation
  - Broad fallback behavior
  - Privacy, latency, and model-cost considerations

- **Architecture**
  - Module responsibilities and data flow
  - Form state transitions
  - Pi Editor integration
  - Markdown rendering and theme invalidation
  - ANSI-safe wrapping and viewport calculations
  - TUI-only mode guards

- **Development and testing**
  - Repository setup and development commands
  - Unit, integration, rendering, and extraction tests
  - Terminal protocol and tiny-viewport test fixtures
  - Coverage expectations
  - Manual TUI smoke-test matrix

- **Release and deployment**
  - Versioning policy and changelog process
  - Git tags and release checklist
  - Synchronizing the auto-discovered extension copy
  - Package publication considerations
  - Rollback procedure

- **Troubleshooting**
  - Missing TUI or unsupported run mode
  - No authenticated extraction model
  - Malformed extraction output and fallback activation
  - Keybindings that differ by terminal
  - Rendering, scrolling, cursor, and IME issues
  - Conflicts with other question extensions

- **Security and privacy**
  - Pi extension trust and local execution permissions
  - Content sent to extraction providers
  - Handling sensitive prompts and answers
  - Safe logging and diagnostic guidance
