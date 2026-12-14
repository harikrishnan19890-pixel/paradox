from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class RepoNode(BaseModel):
    name: str
    path: str
    type: Literal["tree", "blob"]
    size: Optional[int] = None
    isImportant: Optional[bool] = None
    children: Optional[list["RepoNode"]] = None


RepoNode.model_rebuild()


class KeyFileSnippet(BaseModel):
    path: str
    content: str
    size: int


class TechStack(BaseModel):
    languages: list[str] = Field(default_factory=list)
    frameworks: list[str] = Field(default_factory=list)
    libraries: list[str] = Field(default_factory=list)
    databases: list[str] = Field(default_factory=list)
    tools: list[str] = Field(default_factory=list)


class EnvVariableInfo(BaseModel):
    name: str
    description: str
    required: bool


class RunCommandInfo(BaseModel):
    label: str
    command: str


class SystemSetupStep(BaseModel):
    title: str
    description: str
    command: str = ""
    windowsCommand: str = ""
    notes: str = ""


class GettingStartedInfo(BaseModel):
    prerequisites: list[str] = Field(default_factory=list)
    cloneCommand: str = ""
    installation: list[str] = Field(default_factory=list)
    dependenciesSummary: str = ""
    envVariables: list[EnvVariableInfo] = Field(default_factory=list)
    runCommands: list[RunCommandInfo] = Field(default_factory=list)
    systemSteps: list[SystemSetupStep] = Field(default_factory=list)
    verificationSteps: list[str] = Field(default_factory=list)
    troubleshootingNotes: list[str] = Field(default_factory=list)


class ImportantFile(BaseModel):
    path: str
    role: str


class LanguageBreakdown(BaseModel):
    name: str
    bytes: int
    percentage: float


class RepositoryMetadata(BaseModel):
    owner: str
    name: str
    fullName: str
    url: str
    description: str
    primaryLanguage: str
    languagesBreakdown: list[LanguageBreakdown] = Field(default_factory=list)
    defaultBranch: str
    stars: int
    forks: int
    openIssues: int
    license: Optional[str] = None
    topics: list[str] = Field(default_factory=list)
    totalFiles: int
    totalFolders: int
    updatedAt: str
    analyzedAt: str


class RepositoryAnalysis(BaseModel):
    id: str
    metadata: RepositoryMetadata
    overview: str
    architectureDiagram: str = ""
    techStack: TechStack
    gettingStarted: GettingStartedInfo
    importantFiles: list[ImportantFile] = Field(default_factory=list)
    suggestedQuestions: list[str] = Field(default_factory=list)
    tree: list[RepoNode] = Field(default_factory=list)
    flatPaths: list[str] = Field(default_factory=list)
    keyFiles: list[KeyFileSnippet] = Field(default_factory=list)


class FileContentResponse(BaseModel):
    path: str
    name: str
    content: str
    size: int
    language: str
    isBinary: bool
    truncated: bool


class AnalyzeRepoRequest(BaseModel):
    url: str = ""
    forceReindex: bool = False


class ChatMessageInput(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ActiveFileContext(BaseModel):
    path: str
    content: str


class RepoChatContext(BaseModel):
    fullName: str
    description: str = ""
    primaryLanguage: str = "Multiple"
    defaultBranch: str = "main"
    overview: str = ""
    flatPaths: list[str] = Field(default_factory=list)
    keyFiles: list[KeyFileSnippet] = Field(default_factory=list)


class ChatRequest(BaseModel):
    repoContext: Optional[RepoChatContext] = None
    messages: list[ChatMessageInput] = Field(default_factory=list)
    question: str = ""
    activeFile: Optional[ActiveFileContext] = None


class StructuredRepoAnalysisPayload(BaseModel):
    """Schema enforced on Gemini structured JSON output during repository analysis."""

    overview: str
    architectureDiagram: str
    techStack: TechStack
    gettingStarted: GettingStartedInfo
    importantFiles: list[ImportantFile]
    suggestedQuestions: list[str]
