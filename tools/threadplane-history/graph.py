"""Deterministic streaming model inside a real checkpointed LangGraph graph."""
from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.messages import message_chunk_to_message
from langgraph.graph import END, START, MessagesState, StateGraph


async def reply(state: MessagesState):
    last = next(m for m in reversed(state["messages"]) if m.type == "human")
    model = FakeListChatModel(responses=[f"Answer to {last.content}."], sleep=0.04)
    result = None
    async for chunk in model.astream([last]):
        result = chunk if result is None else result + chunk
    return {"messages": [message_chunk_to_message(result)]}


builder = StateGraph(MessagesState)
builder.add_node("reply", reply)
builder.add_edge(START, "reply")
builder.add_edge("reply", END)
graph = builder.compile()
