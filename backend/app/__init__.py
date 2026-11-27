import asyncio
import sys

# psycopg3 async mode on Windows requires SelectorEventLoop instead of ProactorEventLoop.
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
