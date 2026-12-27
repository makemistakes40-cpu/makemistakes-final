/**
 * The 14 roles behind one product, in the order the work moves between them.
 * Students do one small piece of each role's work. Nobody writes code here.
 *
 * Every example uses the same made-up product, Tiffin (lunch boxes for hostel
 * students), so a student can follow one product through all the roles.
 */

export const STAGES = [
  { id: "understand", name: "Understand", goal: "Agree on the problem and what to build first" },
  { id: "design", name: "Design", goal: "Decide what people see and do" },
  { id: "plan", name: "Plan", goal: "Decide how the parts fit together" },
  { id: "build", name: "Build", goal: "Turn decisions into clear instructions" },
  { id: "check", name: "Check", goal: "Find problems before users do" },
  { id: "launch", name: "Launch", goal: "Put it online safely" },
  { id: "improve", name: "Improve", goal: "Learn what to change next" },
] as const;

export type StageId = (typeof STAGES)[number]["id"];

export interface RoleQuestion {
  id: string;
  label: string;
  hint: string;
  /** A good answer for Tiffin, the example product. */
  example: string;
  /** What a good answer has. Shown to the student and used by the review. */
  good: string;
  /** Something an AI tool wrote for Tiffin, with a mistake to find. */
  aiWrote?: string;
}

export interface Role {
  id: string;
  name: string;
  stage: StageId;
  /** The role in one sentence. */
  about: string;
  day: string[];
  receives: string;
  handsOver: string;
  /** What goes wrong in a team without this role. */
  without: string;
  /** How this role gets good work out of an AI tool. */
  ai: { weak: string; strong: string; check: string };
  internships: string[];
  task: string;
  questions: RoleQuestion[];
  /** Earlier roles whose work this one needs. */
  uses: string[];
}

export const EXAMPLE_PRODUCT = "Tiffin, an app where hostel students order home-cooked lunch boxes";

export const ROLES: Role[] = [
  {
    id: "product-manager",
    name: "Product Manager",
    stage: "understand",
    about: "Decides which problem is worth solving and what the team builds first.",
    day: [
      "Talks to users and reads what they complain about",
      "Chooses what to build now, later and never",
      "Explains the goal to designers, engineers and the business",
    ],
    receives: "A problem that real people have, and your research about it.",
    handsOver: "One clear goal, the first version, and the things you left out.",
    without: "The team builds everything that sounds nice. Months later the product does ten things and solves nothing.",
    ai: {
      weak: "Give me features for a food app.",
      strong:
        "Hostel students skip lunch because the mess food is bad and delivery costs too much. Suggest five small features for a first version, and say which user problem each one solves.",
      check: "AI loves to add features. Cross out every one that doesn't solve the main problem.",
    },
    internships: ["Product Management Intern", "Associate Product Manager (APM) Intern", "Founder's Office Intern"],
    task: "Choose the goal and the first version",
    questions: [
      {
        id: "goal",
        label: "Who has the problem, and what will change for them?",
        hint: "Name one group of people and one result you could measure.",
        example:
          "Hostel students who skip lunch three or more days a week. With Tiffin they eat a proper lunch on at least four of five college days, for under 80 rupees.",
        good: "Names one specific group and one result that could be measured.",
      },
      {
        id: "first-version",
        label: "Which two or three things must the first version do?",
        hint: "Only keep what people need to get that result.",
        example:
          "See tomorrow's menu from cooks nearby, order one box before 9 pm, and pay when it arrives. That is enough for a student to eat lunch.",
        good: "Lists two or three things, and each one is needed for the result in the first answer.",
      },
      {
        id: "left-out",
        label: "What did you leave out on purpose, and why?",
        hint: "Saying no is the hardest part of this job.",
        example:
          "Ratings and monthly plans. Ratings mean nothing until we have many orders, and nobody buys a monthly plan before they trust the food.",
        good: "Names at least one real thing left out, with a reason linked to the goal.",
      },
    ],
    uses: [],
  },
  {
    id: "business-analyst",
    name: "Business Analyst",
    stage: "understand",
    about: "Finds out how things work today and writes the exact rules the product must follow.",
    day: [
      "Asks people how they do the job now, step by step",
      "Writes rules so that nobody has to guess",
      "Checks whether the product makes sense as a business",
    ],
    receives: "The goal and the first version from the Product Manager.",
    handsOver: "How things work today, and the rules for the new product.",
    without: "Every engineer invents their own rules. One screen says orders close at 9, another accepts them at 11.",
    ai: {
      weak: "Write requirements for my app.",
      strong:
        "Students can order until 9 pm for the next day, and a cook can make at most 30 boxes. List every situation where these two rules clash or leave something unclear.",
      check: "AI writes rules that sound complete. Look for the case it forgot, such as what happens at exactly 9 pm.",
    },
    internships: ["Business Analyst Intern", "Business Operations Intern", "Consulting Intern"],
    task: "Write down how it works today and the new rules",
    questions: [
      {
        id: "today",
        label: "How do people handle this problem today, step by step?",
        hint: "Three to five steps. Mark the step that hurts most.",
        example:
          "They walk to the mess, see the menu, leave, open a delivery app, find that a meal costs 180 rupees, and buy biscuits instead. The worst step is finding out about the food only after walking there.",
        good: "Gives real steps in order and says which one causes the most trouble.",
      },
      {
        id: "rules",
        label: "Write three rules your product must always follow",
        hint: "Use numbers, times and limits, so two people would read each rule the same way.",
        example:
          "Orders for tomorrow close at 9 pm. A cook can't get more than 30 orders a day. A student can cancel for free until 9 pm, and not after.",
        good: "Gives three rules that are exact enough to test, with a number, time, limit or clear condition.",
      },
    ],
    uses: ["product-manager"],
  },
  {
    id: "product-owner",
    name: "Product Owner",
    stage: "understand",
    about: "Turns the goal into small pieces of work, puts them in order, and says when each one is done.",
    day: [
      "Splits big ideas into small stories a team can finish in days",
      "Keeps the list of work in order of value",
      "Checks finished work and accepts it or sends it back",
    ],
    receives: "The goal from the Product Manager and the rules from the Business Analyst.",
    handsOver: "An ordered list of stories, each with a clear meaning of done.",
    without: "Everyone is busy and nothing is finished, because nobody agreed on what finished means.",
    ai: {
      weak: "Write user stories for ordering food.",
      strong:
        "Write one user story for ordering a lunch box before 9 pm. Add four checks that prove it works, and include one check for when the cook is full.",
      check: "AI's checks are often vague, such as 'works well'. Change each into something you can answer with yes or no.",
    },
    internships: ["Product Owner Intern", "Agile / Scrum Intern", "Project Coordinator Intern"],
    task: "Write the most important story and what done means",
    questions: [
      {
        id: "story",
        label: "Write your most important user story",
        hint: "As a (who), I want to (do what), so that (why).",
        example:
          "As a hostel student, I want to order tomorrow's lunch in under a minute, so that I don't have to think about food between classes.",
        good: "Says who, what and why, and the why matches the product's goal.",
      },
      {
        id: "done",
        label: "How will you know this story is done? Give three checks",
        hint: "Each check should have a yes or no answer.",
        example:
          "The student sees at least one menu for tomorrow. After ordering, a message shows the cook, the price and the delivery time. After 9 pm the order button is off and says why.",
        good: "Gives three checks that can each be answered with yes or no by looking at the product.",
      },
      {
        id: "order",
        label: "What would you build second, and why not first?",
        hint: "Think about what depends on what.",
        example:
          "Cancelling an order. It matters, but there is nothing to cancel until ordering works, and in the first week we can handle it by phone.",
        good: "Names one next piece of work and gives a reason about value or order of work.",
      },
    ],
    uses: ["product-manager", "business-analyst"],
  },
  {
    id: "ui-ux-designer",
    name: "UI/UX Designer",
    stage: "design",
    about: "Decides what people see, what they do next, and how it feels when something goes wrong.",
    day: [
      "Draws the path a user takes from start to finish",
      "Sketches screens and tests them on real people",
      "Chooses words, sizes and colours so nobody has to think",
    ],
    receives: "The user, the most important story and the rules.",
    handsOver: "The path, the screens, and what each screen shows when things go wrong.",
    without: "Everything works and nobody can use it. People leave at the first confusing screen and never say why.",
    ai: {
      weak: "Design a beautiful screen for a food app.",
      strong:
        "Describe a phone screen where a student in a hurry picks tomorrow's lunch. One main button. Show the price, the cook and the time left to order. Also describe the screen when no cook is available.",
      check: "AI draws the perfect day. Ask what the screen shows when it's empty, slow or broken.",
    },
    internships: ["UI/UX Design Intern", "Product Design Intern", "UX Research Intern"],
    task: "Draw the main path in words",
    questions: [
      {
        id: "path",
        label: "Describe the main path, screen by screen",
        hint: "Three to six screens. For each one, say what the user sees and the one thing they do.",
        example:
          "Home: tomorrow's three menus, tap one. Menu: dishes, price and cook, tap Order. Confirm: address and total, tap Confirm. Done: delivery time and a cancel button.",
        good: "Gives a sequence of screens, with what the user sees and one main action on each.",
      },
      {
        id: "trouble",
        label: "Pick one thing that can go wrong. What does the user see then?",
        hint: "Write the actual words on the screen.",
        example:
          "The cook is full. The screen says 'Asha's kitchen is full for tomorrow. Two other cooks still have boxes', and shows them right below.",
        good: "Names a real problem, gives the words the user sees, and offers a way forward.",
      },
      {
        id: "choice",
        label: "Describe one design choice where you had two options. Why this one?",
        hint: "For example a list or a map, one long page or three short ones.",
        example:
          "A list of cooks instead of a map. A map looks nicer, but everyone delivers to the same hostel, so distance doesn't matter and price does.",
        good: "Names two real options and gives a reason about the user, not about taste.",
      },
    ],
    uses: ["business-analyst", "product-owner"],
  },
  {
    id: "software-architect",
    name: "Software Architect",
    stage: "plan",
    about: "Decides which big parts the product has and how they work together.",
    day: [
      "Splits the product into parts that can be built separately",
      "Chooses ready-made services or decides to build something new",
      "Thinks about what breaks when ten times more people come",
    ],
    receives: "The screens from the designer and the rules from the analyst.",
    handsOver: "A simple map of the parts, and the reasons behind the big choices.",
    without: "Parts are glued together as they come. After six months a small change breaks three other things.",
    ai: {
      weak: "What is the best architecture for my app?",
      strong:
        "200 students will use this in one hostel, and one person looks after it. Suggest the simplest set of parts, and tell me what I would have to change at 20,000 students.",
      check: "AI suggests what big companies use. Ask whether a small team really needs each part.",
    },
    internships: ["Software Engineering Intern", "Solutions Architect Intern", "Technical Consultant Intern"],
    task: "Draw the parts and explain one big choice",
    questions: [
      {
        id: "parts",
        label: "What are the main parts of your product, and what does each one do?",
        hint: "Three to five parts. Plain words are fine.",
        example:
          "The app students see. A page for cooks. The part that checks the rules and saves orders. The place where data is stored. A message service that sends the confirmation.",
        good: "Lists at least three parts, and each has one clear job.",
      },
      {
        id: "follow",
        label: "Follow one action through the parts. What happens, in order?",
        hint: "Start with a tap by the user and end with what they see.",
        example:
          "The student taps Confirm. The rules part checks that it's before 9 pm and that the cook has space. It saves the order, asks the message service to tell the cook, and the app shows the delivery time.",
        good: "Follows one action through the parts in a sensible order, including at least one check.",
      },
      {
        id: "buy-or-build",
        label: "Name one part you would not build yourself. What would you use, and what's the risk?",
        hint: "Payments, sign-in, maps and messages are common ones.",
        example:
          "Payments. We'd use a payment company because handling cards ourselves is dangerous. The risk is that when they are down, nobody can pay, so we also allow cash.",
        good: "Names a part to buy or reuse, gives a reason, and names one honest risk.",
      },
    ],
    uses: ["business-analyst", "ui-ux-designer"],
  },
  {
    id: "database-engineer",
    name: "Database Engineer",
    stage: "plan",
    about: "Decides what the product remembers, how it's connected, and who may see it.",
    day: [
      "Lists the things the product stores and how they connect",
      "Makes sure the same fact is never stored in two places",
      "Plans backups, so a mistake doesn't lose everything",
    ],
    receives: "The parts from the architect and the rules from the analyst.",
    handsOver: "A list of what is stored, how it connects, and what must never happen to it.",
    without: "Data is saved wherever it fits. Soon two screens show two different prices for the same lunch.",
    ai: {
      weak: "Create a database for a food app.",
      strong:
        "We store students, cooks, menus and orders. A cook changes a price on Monday. Sunday's orders must keep the old price. How should the price be stored?",
      check: "Ask AI what happens to old records when something changes. That's where its mistakes hide.",
    },
    internships: ["Database Intern", "Data Engineering Intern", "SQL Developer Intern"],
    task: "Decide what the product remembers",
    questions: [
      {
        id: "things",
        label: "Which things does your product store, and what does it know about each?",
        hint: "Three to five things, with a few details for each.",
        example:
          "Student: name, room, phone. Cook: name, kitchen, boxes per day. Menu: date, dishes, price, cook. Order: student, menu, price on that day, status.",
        good: "Lists at least three things with sensible details, and shows how some of them connect.",
      },
      {
        id: "find-mistake",
        label: "An AI tool gave this answer for Tiffin. What is wrong with it?",
        hint: "Think about what happens next month, not today.",
        aiWrote:
          "Store the price only on the menu. When you show an old order, read the price from the menu. This avoids storing the price twice.",
        example:
          "Look at what an old order shows after the cook changes the price. Then say what should be stored instead. (Your own words, please.)",
        good: "Explains that old orders would show the new price after a change, and says the price has to be kept with the order.",
      },
      {
        id: "private",
        label: "Which stored detail is the most private? Who may see it, and when do you delete it?",
        hint: "Collecting less is the safest choice.",
        example:
          "The phone number. Only the cook of an open order sees it, so they can call at the door. We delete it 30 days after the student closes the account.",
        good: "Names one private detail from the product, who may see it, and when it goes away.",
      },
    ],
    uses: ["business-analyst", "software-architect"],
  },
  {
    id: "frontend-developer",
    name: "Frontend Developer",
    stage: "build",
    about: "Turns the design into the screens people touch.",
    day: [
      "Builds screens from the designer's work",
      "Handles slow internet, small phones and wrong input",
      "Often lets AI write the first version, then checks every detail",
    ],
    receives: "Screens from the designer and the parts from the architect.",
    handsOver: "Working screens that ask the backend for what they show.",
    without: "There is a clever machine that nobody can press a button on.",
    ai: {
      weak: "Make the order page.",
      strong:
        "Build the order page for phones. Show dish, price, cook and the time left to order. One button: Order. While it's sending, turn the button off. If the cook is full, say so and show two other cooks.",
      check: "Try it on a small phone, press the button twice, and switch the internet off.",
    },
    internships: ["Frontend Developer Intern", "Web Development Intern", "React Developer Intern"],
    task: "Write the instructions for one screen",
    questions: [
      {
        id: "brief",
        label: "Write the instructions an AI tool or a developer needs to build your most important screen",
        hint: "What it shows, the main button, what happens after a tap, and what it shows when loading, empty or broken.",
        example:
          "Order page, made for phones first. Shows dish, price, cook and a countdown to 9 pm. Main button: Order for tomorrow. While sending, the button is off and says Ordering. If it fails, keep the choice and say 'We couldn't place the order. Try again'. If no cook is free, show 'All full for tomorrow' and a reminder button.",
        good: "Says what is on the screen, the main action, what happens after it, and at least one state for loading, empty or failing.",
      },
      {
        id: "try",
        label: "The screen is ready. Which three things would you try before you accept it?",
        hint: "Try to break it.",
        example:
          "Tap Order twice quickly and see whether I get two orders. Open it on a small old phone. Turn off the internet in the middle of an order.",
        good: "Gives three concrete things to try that could uncover real problems.",
      },
    ],
    uses: ["ui-ux-designer", "software-architect"],
  },
  {
    id: "backend-developer",
    name: "Backend Developer",
    stage: "build",
    about: "Builds the part nobody sees: it checks the rules, saves the data and answers the app.",
    day: [
      "Turns the analyst's rules into checks that can't be skipped",
      "Decides what each request may do and what it answers",
      "Finds out why something failed at two in the morning",
    ],
    receives: "Rules from the analyst, and what is stored from the database engineer.",
    handsOver: "Safe answers for the app, and clear messages when something isn't allowed.",
    without: "The app looks finished, but nothing is saved and every rule can be broken.",
    ai: {
      weak: "Write the backend for orders.",
      strong:
        "Placing an order: check that the student is signed in, that it's before 9 pm in India, and that the cook has fewer than 30 orders. Two students may order the last box at the same moment. Only one may get it.",
      check: "Ask what happens when two people do the same thing at the same time.",
    },
    internships: ["Backend Developer Intern", "Python / Node.js Intern", "API Developer Intern"],
    task: "Write the instructions for one action",
    questions: [
      {
        id: "brief",
        label: "Pick your product's most important action. What must be checked before it is saved, in order?",
        hint: "Who is asking, is it allowed, is the information correct, and what if something is missing?",
        example:
          "Placing an order. First: is the student signed in? Then: is it before 9 pm? Does the cook still have boxes? Is the price the one on the menu, not one sent by the app? Then save the order and answer with the delivery time.",
        good: "Gives an ordered list of checks for one action, including who is asking and at least one of the product's rules.",
      },
      {
        id: "find-mistake",
        label: "An AI tool wrote this plan for Tiffin. What is wrong with it?",
        hint: "Who controls the app on the student's phone?",
        aiWrote:
          "The app checks the time and hides the button after 9 pm. The server can then save every order it receives, because late orders are never sent.",
        example:
          "Think about a person who doesn't use the button but sends the order directly. Where must the check happen? (Your own words, please.)",
        good: "Explains that checks in the app can be skipped or changed, so the server has to check the time itself.",
      },
    ],
    uses: ["business-analyst", "database-engineer"],
  },
  {
    id: "mobile-developer",
    name: "Mobile Developer",
    stage: "build",
    about: "Makes the product work well on a phone: in the sun, with one hand and bad internet.",
    day: [
      "Builds for many phones, big and small, new and old",
      "Uses the camera, location and notifications with care",
      "Gets the app through the app stores' rules",
    ],
    receives: "Screens from the designer and answers from the backend.",
    handsOver: "An app, or a site that feels like one, that people keep on their phone.",
    without: "The product is made on a big screen. Most of its users open it on a small one and leave.",
    ai: {
      weak: "Convert my website to an app.",
      strong:
        "Students open this between classes on cheap Android phones with weak internet. List what must still work offline, and which one notification is worth sending each day.",
      check: "AI asks for every permission. Remove all those you can't explain to a user in one sentence.",
    },
    internships: ["Android Developer Intern", "iOS Developer Intern", "Flutter / React Native Intern"],
    task: "Decide what the phone version needs",
    questions: [
      {
        id: "moment",
        label: "Where is your user when they open this on a phone, and what must work there?",
        hint: "Think about time, place, noise and internet.",
        example:
          "Walking between classes with one hand free and weak internet. The menu must load in two seconds, buttons must be reachable with a thumb, and yesterday's order must open offline.",
        good: "Describes a real moment, and what the product must do because of it.",
      },
      {
        id: "app-or-site",
        label: "Does the first version need an app from the store, or is a website enough? Why?",
        hint: "An app costs more time and has to be approved.",
        example:
          "A website is enough. Students open it once a day for a minute, and we can change it the same evening. If we need reminders later, we'll build the app.",
        good: "Chooses one and gives a reason that fits this product, with what they give up or when they would change it.",
      },
    ],
    uses: ["ui-ux-designer", "frontend-developer"],
  },
  {
    id: "integration-engineer",
    name: "Integration Engineer",
    stage: "build",
    about: "Connects the product to services other companies run, and plans for the day they fail.",
    day: [
      "Connects payments, messages, maps or sign-in",
      "Reads other companies' documents and finds the traps",
      "Makes sure one broken service doesn't stop the whole product",
    ],
    receives: "The parts you chose not to build, from the architect.",
    handsOver: "Connections that work, and a plan for when they don't.",
    without: "A payment goes through, the order is lost, and nobody can say where the money is.",
    ai: {
      weak: "Add payments.",
      strong:
        "A student pays, then closes the app before it says 'paid'. How do we find out that the money arrived, and how do we make sure we never create the order twice?",
      check: "Ask for the bad cases: paid but no order, order but not paid, and the same message arriving twice.",
    },
    internships: ["Integration Engineer Intern", "API Integration Intern", "Automation Intern"],
    task: "Connect one outside service safely",
    questions: [
      {
        id: "service",
        label: "Which outside service does your product need? What do you send it, and what comes back?",
        hint: "If you need none, choose messages or email.",
        example:
          "A message service. We send the student's phone number, the cook's name and the delivery time. It answers with 'delivered' or 'failed'.",
        good: "Names one service, what is sent and what comes back.",
      },
      {
        id: "failure",
        label: "That service stops working for an hour. What does your user see, and what do you do later?",
        hint: "The product shouldn't stop because of it.",
        example:
          "The order still works, and the screen shows the delivery time. We save the unsent messages and send them when the service is back, but only if the lunch hasn't been delivered yet.",
        good: "Keeps the product useful during the failure and says how it catches up afterwards.",
      },
    ],
    uses: ["software-architect", "backend-developer"],
  },
  {
    id: "qa-engineer",
    name: "QA Engineer",
    stage: "check",
    about: "Tries to break the product before users do, and describes problems so they can be fixed.",
    day: [
      "Uses the product in ways nobody planned",
      "Writes reports that let someone else see the same problem",
      "Decides with the team what must be fixed before launch",
    ],
    receives: "The finished screens, and the checks from the Product Owner.",
    handsOver: "A list of what works, what doesn't, and what must wait.",
    without: "Your first users are your testers. They don't send reports, they just leave.",
    ai: {
      weak: "Test my app.",
      strong:
        "Here is the rule: orders close at 9 pm. List ten situations around this rule that could go wrong, including phones with the wrong time and orders sent at 8:59.",
      check: "AI tests the happy path. Add the lazy, the hurried and the nasty user yourself.",
    },
    internships: ["QA / Software Testing Intern", "Automation Testing Intern", "Quality Analyst Intern"],
    task: "Test your own plan",
    questions: [
      {
        id: "cases",
        label: "Write three tests: one normal, one unusual, one where the user does something wrong",
        hint: "For each: what I do, and what should happen.",
        example:
          "Normal: I order at 6 pm and see the delivery time. Unusual: I order at 8:59 and the internet is slow, and it still counts. Wrong: I order twice, and the app asks whether I want two boxes.",
        good: "Gives three different tests, each with an action and an expected result.",
      },
      {
        id: "report",
        label: "Imagine one of them fails. Write the bug report",
        hint: "Steps, what you expected, what happened, how bad it is.",
        example:
          "Steps: open the order page, tap Order twice quickly. Expected: one order. What happened: two orders, both to be paid. Bad: yes, people pay twice. Fix before launch.",
        good: "Lets someone else repeat the problem: steps, expected result, actual result and how serious it is.",
      },
    ],
    uses: ["product-owner", "frontend-developer"],
  },
  {
    id: "security-engineer",
    name: "Security Engineer",
    stage: "check",
    about: "Thinks like an attacker so that users' data and money stay safe.",
    day: [
      "Asks who could misuse each part, and how",
      "Checks that people only see what is theirs",
      "Prepares for the day something leaks",
    ],
    receives: "What is stored, the checks in the backend, and the outside services.",
    handsOver: "The biggest risks, and what must be fixed before launch.",
    without: "Someone changes one number in a link and reads every student's address.",
    ai: {
      weak: "Is my app secure?",
      strong:
        "Each order has a page at /order/1042. What can a signed-in student do by changing the number, and what must the server check?",
      check: "AI says 'it's secure' easily. Ask it to attack the product instead of praising it.",
    },
    internships: ["Cybersecurity Intern", "Application Security Intern", "SOC Analyst Intern"],
    task: "Attack your own product on paper",
    questions: [
      {
        id: "attack",
        label: "How could someone misuse your product? Describe one way, and how you stop it",
        hint: "It can be a stranger, a normal user or someone on your own team.",
        example:
          "A student orders 30 boxes from one cook without paying, to annoy them. We allow at most two boxes per student a day and ask for a confirmed phone number.",
        good: "Describes one realistic misuse of this product and a step that really stops it.",
      },
      {
        id: "find-mistake",
        label: "An AI tool wrote this about Tiffin. What is wrong with it?",
        hint: "Being signed in is not the same as being allowed.",
        aiWrote:
          "The order page is safe because only signed-in users can open it. The link contains the order number, for example /order/1042.",
        example:
          "Imagine you're signed in and you change 1042 to 1043. What do you see, and what should the server ask first? (Your own words, please.)",
        good: "Explains that any signed-in person could open others' orders by changing the number, and that the server must check whose order it is.",
      },
    ],
    uses: ["database-engineer", "backend-developer"],
  },
  {
    id: "devops-engineer",
    name: "DevOps Engineer",
    stage: "launch",
    about: "Puts the product online, keeps it running, and brings it back when it falls.",
    day: [
      "Moves new versions online without stopping the product",
      "Watches for slowness and errors",
      "Practises how to go back to the last good version",
    ],
    receives: "A checked product, and the list of what must be fixed first.",
    handsOver: "A live product, with someone watching it.",
    without: "The launch works on one laptop. Online it breaks, and nobody knows how to go back.",
    ai: {
      weak: "Deploy my app.",
      strong:
        "Write a launch checklist for a small web product with one database. Include where secret keys live, how to go back to the old version, and what to look at in the first hour.",
      check: "Never paste passwords or secret keys into an AI tool.",
    },
    internships: ["DevOps Intern", "Cloud Engineering Intern", "Site Reliability Intern"],
    task: "Plan the launch day",
    questions: [
      {
        id: "checklist",
        label: "Write your launch checklist: what happens before, during and in the first hour after",
        hint: "Five to seven short points.",
        example:
          "Before: serious bugs fixed, data backed up, secret keys saved with the host. During: go online at 10 am, not at 9 pm, and place one real order. After: watch errors, check that cooks get messages, answer the first students.",
        good: "Has points for before, during and after the launch, including a backup or a real test after going online.",
      },
      {
        id: "rollback",
        label: "Ten minutes after launch, orders stop working. What do you do first, and what later?",
        hint: "Help the users first. Look for the reason afterwards.",
        example:
          "First I go back to the last working version and put a short note on the page. Then I tell the cooks. When it's calm, I look at the errors from those ten minutes and fix the cause.",
        good: "Brings the product back first, tells people, and looks for the cause afterwards.",
      },
    ],
    uses: ["qa-engineer", "security-engineer"],
  },
  {
    id: "product-analyst",
    name: "Product Analyst",
    stage: "improve",
    about: "Uses numbers to find out whether the product really helps, and what to change next.",
    day: [
      "Follows where people stop and leave",
      "Separates numbers that matter from numbers that flatter",
      "Brings the next question back to the Product Manager",
    ],
    receives: "A live product and the goal set at the very start.",
    handsOver: "What worked, what didn't, and the next thing to try. The circle starts again.",
    without: "The team celebrates 1,000 sign-ups and doesn't notice that only 20 people came back.",
    ai: {
      weak: "Analyse my data.",
      strong:
        "100 students opened the menu, 60 opened a dish, 12 ordered. Give me three possible reasons for the drop from 60 to 12, and how to find out which one is true.",
      check: "AI gives reasons with great confidence. They are guesses until you check them with users.",
    },
    internships: ["Product Analyst Intern", "Data Analyst Intern", "Growth Intern"],
    task: "Decide how you'll know it works",
    questions: [
      {
        id: "number",
        label: "Which one number tells you that your product helps people? Which number would fool you?",
        hint: "Go back to the goal you wrote as Product Manager.",
        example:
          "Students who order on three or more days in a week. That means they eat lunch. Sign-ups would fool us, because people sign up once and forget it.",
        good: "Chooses one number linked to the product's goal, and one flattering number with a reason why it misleads.",
      },
      {
        id: "next",
        label: "Half of your users stop at one step. How do you find out why, and what would you try?",
        hint: "Choose the step yourself. Numbers show where, people tell you why.",
        example:
          "They stop at the total price. I'd ask five of them. If the delivery fee surprises them, I'd show the full price on the first screen for one week and compare the orders.",
        good: "Names a step, a way to learn the reason from users, and one change with a way to compare the result.",
      },
    ],
    uses: ["product-manager", "devops-engineer"],
  },
];

export const ROLE_COUNT = ROLES.length;

export function findRole(id: unknown): Role | undefined {
  return ROLES.find((role) => role.id === id);
}

export function rolesInStage(stage: StageId): Role[] {
  return ROLES.filter((role) => role.stage === stage);
}

/** A role opens when every role of the stage before it is done. */
export function isRoleOpen(role: Role, isDone: (roleId: string) => boolean): boolean {
  const index = STAGES.findIndex((stage) => stage.id === role.stage);
  return index === 0 || rolesInStage(STAGES[index - 1].id).every((earlier) => isDone(earlier.id));
}
