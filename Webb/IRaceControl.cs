using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Webb
{
    public interface IRaceControl
    {
        bool StartRace();

        // As StartRace, and with more pilots than the timer can time when ignoreMax.
        bool StartRace(bool ignoreMax) { return StartRace(); }

        // Why the last StartRace was refused. Null when it wasn't, or there's nothing to say.
        string StartProblem { get { return null; } }
    }
}
