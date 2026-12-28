# AI Learning Module setup

The Homework & Assignment module uses the OpenAI Responses API from the ERP backend. Never place the API key in frontend code or commit it to the repository.

Set these backend environment variables in the deployment's secret/environment settings:

- `OPENAI_API_KEY`: required; an API key for the school's OpenAI API project
- `OPENAI_MODEL`: optional; defaults to `gpt-4.1-mini`

Restart/redeploy the backend after adding the secret. The AI actions require an internet connection and are not queued for offline use.

Workflow:
1. Upload a PDF textbook (maximum 25 MB). The ERP saves the PDF in its configured object storage.
2. Select **Generate AI Lesson Plan**. The backend temporarily uploads the PDF to OpenAI, asks for a structured lesson plan, then attempts to delete that temporary OpenAI file. The plan is saved in the ERP database.
3. Review/edit and save the lesson plan, then choose lessons.
4. Generate a question paper and answer key from those selected lesson notes. Review/edit questions and answers.
5. A Principal/Admin approves the pending paper. Approval creates a version and the approved paper cannot be edited through these endpoints.

AI output must be reviewed against the source textbook before use. The school is responsible for its OpenAI API account, billing and applicable data-handling approvals.
