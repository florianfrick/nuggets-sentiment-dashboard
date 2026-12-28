# nuggets-sentiment-dashboard

Website hosted on AWS at: https://main.d15pci5w4la9yj.amplifyapp.com/


 This full-stack project is an analytics dashboard for the Denver Nuggets that scrapes r/DenverNuggets Reddit threads, performs sentiment analysis using Gemini, and visualizes the data against boxscore performance to track season trends.



**Technical Architecture**
- Frontend: React, Vite, TailwindCSS, and Recharts for high-performance data visualization.
- API Layer: AWS AppSync (GraphQL) for real-time data fetching and subscription capabilities.
- Database: AWS DynamoDB designed with single-table architecture for efficient querying of time-series data.
- Backend Processing: Automated Python scripts scrape Reddit, fetch NBA boxscores, and call Gemini's Gemma model for one-shot sentiment analysis. Player rows are derived from each game's boxscore, so roster changes are picked up automatically.
- Agentic AI Chat: AWS Lambda (`askNuggetsAI`) using DeepSeek with tool calling over DynamoDB, invoked by AppSync and streaming answers back through a subscription.

**Agentic RAG Chat Feature**
- This feature allows users to ask complex questions that are answered by combining real-time data retrieval with generative AI capabilities.
- Includes conversation history and context-aware responses, making it possible to have a dynamic dialogue about Nuggets performance and fan sentiment trends.
- Shows thought process and tool calls for transparency, allowing users to understand how the AI arrived at its conclusions.
